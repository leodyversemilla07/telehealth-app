import "@telehealth/env/load"
import { CURRENT_PRIVACY_POLICY_VERSION } from "@workspace/shared"
import { type Auth, betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api"
import { twoFactor } from "better-auth/plugins/two-factor"
import {
  getLockoutDuration,
  isLockedOut,
  LOCKOUT_THRESHOLD,
  validatePasswordComplexity,
} from "./password.js"

/**
 * Best-effort trusted client IP for audit/alert attribution.
 *
 * Behind nginx the ONLY trustworthy hop is the one the proxy appends: the
 * LAST value of `x-forwarded-for`, which the trusted reverse proxy appends.
 * The FIRST value and standalone client-supplied `cf-connecting-ip` /
 * `x-real-ip` headers are not trusted.
 */
function trustedClientIp(request?: Request | undefined): string | null {
  const headers = request?.headers
  const xff = headers?.get("x-forwarded-for")
  if (xff) {
    const last = xff.split(",").pop()?.trim()
    if (last) return last
  }
  return null
}

/**
 * Minimal structural type for the subset of Prisma the auth hooks touch.
 * Keeps this package decoupled from the generated client (which lives in the
 * API app); the API's generated PrismaClient is structurally compatible.
 */
export interface AuthPrisma {
  user: {
    findUnique: (args: { where: { email: string } }) => Promise<{
      id: string
      email: string
      banned: boolean
      banExpires: Date | null
      lockoutUntil: Date | null
      failedLoginAttempts: number
    } | null>
    update: (args: {
      where: { id: string }
      data: { failedLoginAttempts?: number; lockoutUntil?: Date | null }
    }) => Promise<unknown>
  }
  session: {
    deleteMany: (args: {
      where: { userId: string; NOT?: { id: string } }
    }) => Promise<unknown>
  }
  securityAlert: {
    // create args are DB-specific generated types this package can't name;
    // keep the param loose (callers pass the exact data shape) while the
    // reads below stay strictly typed.
    // biome-ignore lint/suspicious/noExplicitAny: structural boundary for the generated Prisma client
    create: (args: { data: any }) => Promise<unknown>
  }
  auditLog: {
    // biome-ignore lint/suspicious/noExplicitAny: structural boundary for the generated Prisma client
    create: (args: { data: any }) => Promise<unknown>
  }
}

export interface AuthDependencies {
  /** The shared Prisma client (generated client from the API app). */
  prisma: AuthPrisma
  /** Sends a plain-text email (used for password reset + verification). */
  sendEmail: (options: {
    to: string
    subject: string
    text?: string
    html?: string
    critical?: boolean
  }) => Promise<void>
  /** Sends a plain-text security alert email. */
  sendSecurityAlertEmail: (
    email: string,
    title: string,
    message: string,
  ) => Promise<void>
}

/**
 * Build the Better Auth server instance.
 *
 * ENV TIMING: better-auth's module graph snapshots NODE_ENV and the auth
 * secret at import time, so the workspace .env must be loaded BEFORE anything
 * transitively imports better-auth. apps/api/src/main.ts does this with
 * `import "@telehealth/env/load"` as its first line; we redundantly load it
 * here too so the factory works even if a future host forgets. This factory
 * reads process.env at CALL time only, so it never depends on module load order.
 */
export function createAuth(deps: AuthDependencies): Auth {
  const trustedOrigins = (
    process.env.CORS_ORIGIN || "http://localhost:3000,http://localhost:3001"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)

  return betterAuth({
    appName: "Telehealth App",
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL || "http://localhost:3001",
    trustedOrigins,
    database: prismaAdapter(deps.prisma, {
      provider: "postgresql",
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      sendResetPassword: async (data: {
        user: { email: string }
        url: string
        token: string
      }) => {
        // critical: true — if the reset email fails to send we must NOT tell
        // the user it went through. The thrown error surfaces as an explicit
        // failure.
        await deps.sendEmail({
          to: data.user.email,
          subject: "[Telehealth App] Reset Your Password",
          text: `Hello,

We received a request to reset the password for your Telehealth App account.

Open this link to choose a new password:
${data.url}

This link expires in 1 hour. If you did not request a password reset, you can ignore this email.

Telehealth App`,
          critical: true,
        })
      },
    },
    emailVerification: {
      // Defining sendVerificationEmail is not enough: Better Auth only sends
      // at registration when this trigger is enabled.
      sendOnSignUp: true,
      sendVerificationEmail: async (data: {
        user: { email: string }
        url: string
        token: string
      }) => {
        await deps.sendEmail({
          to: data.user.email,
          subject: "[Telehealth App] Verify Your Email Address",
          text: `Hello,

Thank you for creating a Telehealth App account.

To verify your email address, open this link:
${data.url}

This link expires in 1 hour.

If you did not create this account, you can ignore this email.

Telehealth App`,
        })
      },
    },

    plugins: [twoFactor()],

    /** Social login providers */
    socialProviders: {
      ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: process.env.GOOGLE_CLIENT_ID,
              clientSecret: process.env.GOOGLE_CLIENT_SECRET,
              redirectURI: process.env.GOOGLE_REDIRECT_URI,
            },
          }
        : {}),
      ...(process.env.APPLE_CLIENT_ID && process.env.APPLE_CLIENT_SECRET
        ? {
            apple: {
              clientId: process.env.APPLE_CLIENT_ID,
              clientSecret: process.env.APPLE_CLIENT_SECRET,
              redirectURI: process.env.APPLE_REDIRECT_URI,
            },
          }
        : {}),
    },
    basePath: "/api/auth",
    /**
     * Session configuration:
     * - Sessions expire after 7 days.
     * - The session token is rotated every `updateAge` (1 day) to mitigate
     *   session fixation.
     * - `freshAge` is intentionally NOT set: it is no longer a documented
     *   option and its runtime default is exactly `updateAge` (3600*24).
     *   Any explicit override would diverge from the documented default.
     */
    session: {
      expiresIn: Number(process.env.SESSION_EXPIRY_SECONDS) || 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      useSecureCookies: process.env.NODE_ENV === "production",
      disableCSRFCheck: false,
      defaultCookieAttributes: {
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        // Only set domain in production with a real domain
        ...(process.env.NODE_ENV === "production" && process.env.COOKIE_DOMAIN
          ? { domain: process.env.COOKIE_DOMAIN }
          : {}),
      },
    },
    /**
     * Account linking: do not auto-link OAuth accounts by default;
     * prevents accidental account merging.
     */
    account: {
      accountLinking: {
        enabled: false,
        trustedProviders: [],
      },
    },
    /**
     * Rate-limiting for auth endpoints (better-auth built-in).
     * Enabled only in production: better-auth's fixed special rules (3
     * sign-ins per 10s) trip constantly during E2E runs and local dev
     * bursts. The Nest throttler still guards the rest of the API either
     * way.
     */
    rateLimit:
      process.env.NODE_ENV === "production"
        ? {
            // enabled:true is explicit and deterministic — it must not depend on
            // better-auth's module-scope NODE_ENV snapshot (which is frozen at
            // import order).
            enabled: true,
            window: 60, // 60-second window
            max: 20, // max 20 auth requests per window
            // Single fork process (pm2) → in-memory counters are shared and
            // accurate. Enabling explicit memory storage makes the per-IP auth
            // rules actually engage (previously the DB-backed default silently
            // no-oped without the rateLimit table, leaving only the account
            // lockout as brute-force guard).
            storage: "memory",
            customRules: {
              // get-session runs on EVERY guarded page load — both the Next.js
              // server-side proxy and the browser client call it. Throttling it
              // would spuriously sign users out. Brute-force / bot protection
              // stays on the auth mutations via the built-in special rules +
              // account lockout.
              "/get-session": false,
              "/get-session-info": false,
            },
          }
        : { enabled: false },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "PATIENT",
          // Server-only: clients must not be able to set their own role
          // (would allow self-registration as ADMIN / privilege escalation).
          // Role is promoted to DOCTOR server-side during doctor registration.
          input: false,
        },
        firstName: {
          type: "string",
          required: false,
        },
        middleName: {
          type: "string",
          required: false,
        },
        lastName: {
          type: "string",
          required: false,
        },
        privacyPolicyAcceptedAt: {
          type: "date",
          required: false,
          returned: false,
        },
        privacyPolicyVersion: {
          type: "string",
          required: false,
          returned: false,
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Defense-in-depth: never trust a client-supplied role on sign-up,
        // regardless of the additionalFields `input: false` flag above.
        if (ctx.path === "/sign-up/email") {
          const role = (ctx.body?.role as string | undefined) ?? "PATIENT"
          if (role !== "PATIENT" && role !== "DOCTOR") {
            return new Response(JSON.stringify({ message: "Invalid role" }), {
              status: 400,
              headers: { "Content-Type": "application/json" },
            })
          }

          // Email verification disables auto-sign-in, so an authenticated
          // follow-up POST /consent cannot work at signup time. Persist the
          // acceptance on the User row inside Better Auth's own user/account
          // transaction instead. The client supplies only the explicit gate;
          // the server owns the timestamp and policy version.
          const body = ctx.body as Record<string, unknown> | undefined
          if (body?.privacyPolicyConsent !== true) {
            return new Response(
              JSON.stringify({
                message: "Privacy Policy consent is required",
              }),
              {
                status: 400,
                headers: { "Content-Type": "application/json" },
              },
            )
          }
          body.privacyPolicyAcceptedAt = new Date()
          body.privacyPolicyVersion = CURRENT_PRIVACY_POLICY_VERSION
          delete body.privacyPolicyConsent
        }

        if (
          ctx.path === "/update-user" &&
          (ctx.body?.privacyPolicyAcceptedAt !== undefined ||
            ctx.body?.privacyPolicyVersion !== undefined)
        ) {
          return new Response(
            JSON.stringify({ message: "Privacy acceptance is immutable" }),
            {
              status: 400,
              headers: { "Content-Type": "application/json" },
            },
          )
        }

        // Validate password complexity on sign-up and password change
        if (ctx.path === "/sign-up/email" || ctx.path === "/change-password") {
          const password = ctx.body?.password as string | undefined
          if (password) {
            const error = validatePasswordComplexity(password)
            if (error) {
              return new Response(JSON.stringify({ message: error }), {
                status: 400,
                headers: { "Content-Type": "application/json" },
              })
            }
          }
        }

        // Auto-compute name from first/middle/last name fields on sign-up
        if (ctx.path === "/sign-up/email") {
          const body = ctx.body as Record<string, unknown> | undefined
          if (body) {
            const firstName = (body.firstName as string) ?? ""
            const middleName = (body.middleName as string) ?? ""
            const lastName = (body.lastName as string) ?? ""
            // If name is not explicitly provided, build it from the three
            // parts
            if (!body.name && (firstName || lastName)) {
              body.name = [firstName, middleName, lastName]
                .filter(Boolean)
                .join(" ")
            }
          }
        }

        // Capture session before sign-out so we can audit-log it in the
        // after hook
        if (ctx.path === "/sign-out") {
          const session = await getSessionFromCtx(ctx)
          if (session) {
            ;(ctx as Record<string, unknown>).__auditSession = session
          }
        }

        // Check account lockout before sign-in
        if (ctx.path === "/sign-in/email") {
          const userEmail = ctx.body?.email as string | undefined
          if (userEmail) {
            const user = await deps.prisma.user.findUnique({
              where: { email: userEmail },
            })
            // Account-enumeration mitigation: banned and locked-out accounts
            // return the SAME generic 401 as bad credentials, so a probing
            // client cannot distinguish "wrong password" from "exists but
            // banned/locked". Rich detail stays in server-side audit logs.
            // (A before-hook short-circuit skips the after hooks entirely,
            // so these responses never miscount the failed-attempt lockout.)
            if (
              user?.banned &&
              (!user.banExpires || user.banExpires > new Date())
            ) {
              return new Response(
                JSON.stringify({ message: "Invalid email or password" }),
                {
                  status: 401,
                  headers: { "Content-Type": "application/json" },
                },
              )
            }
            if (user && isLockedOut(user.lockoutUntil)) {
              return new Response(
                JSON.stringify({ message: "Invalid email or password" }),
                {
                  status: 401,
                  headers: { "Content-Type": "application/json" },
                },
              )
            }
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        // Record a SecurityAlert when the user's password changes
        // successfully
        if (
          ctx.path === "/change-password" &&
          !(ctx.context.returned instanceof Error)
        ) {
          const session = await getSessionFromCtx(ctx)
          if (session) {
            // Revoke all OTHER sessions so a compromised device can't keep a
            // live session after a password change. The current device stays
            // signed in. (Better Auth does not revoke sessions on its own.)
            await deps.prisma.session.deleteMany({
              where: {
                userId: session.user.id,
                NOT: { id: session.session.id },
              },
            })
            await deps.prisma.securityAlert.create({
              data: {
                userId: session.user.id,
                title: "Security Update",
                message:
                  "Your account password was successfully updated. All other sessions were signed out.",
                ipAddress: trustedClientIp(ctx.request),
                userAgent: ctx.request?.headers.get("user-agent") || null,
              },
            })
            await deps.sendSecurityAlertEmail(
              session.user.email,
              "Password Changed",
              "Your account password was successfully updated and all other sessions were signed out. If this wasn't you, please contact support immediately.",
            )
          }
        }

        // Audit log and lockout tracking for login attempts
        if (ctx.path === "/sign-in/email") {
          const userEmail = ctx.body?.email as string | undefined
          const isSuccess = !(ctx.context.returned instanceof Error)
          const ipAddress = trustedClientIp(ctx.request)
          if (userEmail) {
            const user = await deps.prisma.user.findUnique({
              where: { email: userEmail },
            })

            if (isSuccess && user) {
              // Reset failed attempts on successful login
              await deps.prisma.user.update({
                where: { id: user.id },
                data: {
                  failedLoginAttempts: 0,
                  lockoutUntil: null,
                },
              })
              await deps.prisma.auditLog.create({
                data: {
                  action: "User Login",
                  actorId: user.id,
                  actorEmail: user.email,
                  reason: `Successful email login from IP: ${ipAddress ?? "unknown"}`,
                },
              })
            } else if (user) {
              // Increment failed attempts and lock if threshold reached
              const newCount = user.failedLoginAttempts + 1
              const updateData: {
                failedLoginAttempts: number
                lockoutUntil?: Date
              } = {
                failedLoginAttempts: newCount,
              }
              if (newCount >= LOCKOUT_THRESHOLD) {
                updateData.lockoutUntil = getLockoutDuration()
              }
              await deps.prisma.user.update({
                where: { id: user.id },
                data: updateData,
              })
              await deps.prisma.auditLog.create({
                data: {
                  action: "User Login Failed",
                  actorId: user.id,
                  actorEmail: userEmail,
                  reason: `Failed login attempt ${newCount}/${LOCKOUT_THRESHOLD} (IP: ${ipAddress ?? "unknown"})`,
                },
              })
            } else {
              await deps.prisma.auditLog.create({
                data: {
                  action: "User Login Failed",
                  actorId: "unknown",
                  actorEmail: userEmail,
                  reason: `Login attempt for non-existent user (IP: ${ipAddress ?? "unknown"})`,
                },
              })
            }
          }
        }

        // Audit log for sign-out
        if (
          ctx.path === "/sign-out" &&
          !(ctx.context.returned instanceof Error)
        ) {
          const session =
            ((ctx as Record<string, unknown>).__auditSession as {
              user: { id: string; email: string }
            } | null) ?? (await getSessionFromCtx(ctx))
          if (session) {
            const ipAddress = trustedClientIp(ctx.request)
            await deps.prisma.auditLog.create({
              data: {
                action: "User Logout",
                actorId: session.user.id,
                actorEmail: session.user.email,
                reason: `Successful logout (IP: ${ipAddress ?? "unknown"})`,
              },
            })
          }
        }
      }),
    },
  }) as unknown as Auth
}
