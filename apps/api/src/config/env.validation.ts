import { Logger } from "@nestjs/common"
import { z } from "zod"
import {
  getPaymentProviderDefinition,
  listPaymentProviderIds,
  requiredEnvForProvider,
} from "../payments/payment-providers"

const logger = new Logger("Config")

/**
 * Container runtimes (Docker, Kubernetes, systemd) commonly pass optional
 * integrations as empty strings instead of omitting them. Treat an empty
 * (or whitespace-only) string as "not configured" so the schema behaves the
 * same for unset and empty values — otherwise a blank `LIVEKIT_API_KEY`
 * fails validation and the API refuses to boot.
 */
const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value

/** Optional string that treats a blank value as unset. */
const optionalString = (message?: string) =>
  z.preprocess(
    emptyToUndefined,
    message ? z.string().min(1, message).optional() : z.string().optional(),
  )

/** Optional URL that treats a blank value as unset. */
const optionalUrl = (message: string) =>
  z.preprocess(emptyToUndefined, z.string().url(message).optional())

/** Optional positive integer that treats a blank value as unset. */
const optionalPositiveInt = () =>
  z.preprocess(emptyToUndefined, z.coerce.number().int().positive().optional())

export const envSchema = z.object({
  // ── Database ──────────────────────────────────────────────────────────────
  DATABASE_URL: z
    .string({
      error: "DATABASE_URL is required",
    })
    .min(1, "DATABASE_URL must not be empty"),

  // ── Server ────────────────────────────────────────────────────────────────
  PORT: z.coerce.number().min(1).max(65535).default(3001),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  // ── Raw overrides (read directly via process.env, validated here for
  //    fail-fast on bad values; the consumers apply their own defaults) ──────
  THROTTLE_LIMIT: optionalPositiveInt().describe(
    "optional override; throttler.config.ts defaults to 30",
  ),
  REDIS_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .url("REDIS_URL must be a valid URL")
      .refine(
        (value) =>
          value.startsWith("redis://") || value.startsWith("rediss://"),
        "REDIS_URL must use redis:// or rediss://",
      )
      .optional(),
  ),
  CANCELLATION_WINDOW_HOURS: optionalPositiveInt().describe(
    "optional override; appointments.service.ts defaults to 24",
  ),

  // ── Better Auth ───────────────────────────────────────────────────────────
  BETTER_AUTH_SECRET: z
    .string({
      error: "BETTER_AUTH_SECRET is required",
    })
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  BETTER_AUTH_URL: z.string().optional().default("http://localhost:3001"),

  // ── Session cookie domain (production, cross-subdomain) ───────────────────
  COOKIE_DOMAIN: optionalString().describe(
    "session cookie domain in production (e.g. .tele-health.app)",
  ),

  // ── Social / OAuth login (optional; each provider only enabled when both
  //    credentials are present — see coherence check in validate()) ──────────
  GOOGLE_CLIENT_ID: optionalString(),
  GOOGLE_CLIENT_SECRET: optionalString(),
  GOOGLE_REDIRECT_URI: optionalUrl("GOOGLE_REDIRECT_URI must be a valid URL"),
  APPLE_CLIENT_ID: optionalString(),
  APPLE_CLIENT_SECRET: optionalString(),
  APPLE_REDIRECT_URI: optionalUrl("APPLE_REDIRECT_URI must be a valid URL"),

  // ── CORS ──────────────────────────────────────────────────────────────────
  CORS_ORIGIN: z
    .string()
    .optional()
    .default("http://localhost:3000,http://localhost:3001"),

  // ── Object Storage (S3-compatible, optional) ───────────────────────────────
  AWS_REGION: optionalString(),
  AWS_ACCESS_KEY_ID: optionalString(),
  AWS_SECRET_ACCESS_KEY: optionalString(),
  S3_BUCKET: optionalString(),

  // ── Email (Resend SDK — required in production) ──────────────────────────
  RESEND_API_KEY: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .min(
        1,
        "RESEND_API_KEY is required for password resets and email verification",
      )
      .optional(),
  ),
  EMAIL_FROM: optionalString(),

  // ── LiveKit (optional; video endpoints return 403 when absent) ─────────────
  LIVEKIT_URL: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .url("LIVEKIT_URL must be a valid URL")
      .optional()
      .default("wss://localhost:7881"),
  ),
  LIVEKIT_API_KEY: optionalString(
    "LIVEKIT_API_KEY is required for video consultations",
  ),
  LIVEKIT_API_SECRET: optionalString(
    "LIVEKIT_API_SECRET is required for video consultations",
  ),

  // ── Payments (optional; the local test provider is used when unconfigured) ─
  // The provider id is validated against the provider registry, so adding a
  // gateway does not mean touching this schema.
  PAYMENTS_PROVIDER: z
    .string()
    .default("mock")
    .describe(
      `payment gateway: ${listPaymentProviderIds().join(", ")} (mock = local test checkout)`,
    ),
  PAYMENTS_CURRENCY: z.string().min(3).max(3).default("PHP"),
  PAYMENTS_ALLOW_MOCK: z
    .enum(["true", "false"])
    .default("false")
    .describe(
      "allow the local test payment provider in production; only for demos",
    ),
  PAYMONGO_SECRET_KEY: optionalString(
    "PAYMONGO_SECRET_KEY is required when PAYMENTS_PROVIDER=paymongo",
  ),
  PAYMONGO_WEBHOOK_SECRET: optionalString(
    "PAYMONGO_WEBHOOK_SECRET is required to verify PayMongo webhooks",
  ),
  STRIPE_SECRET_KEY: optionalString(
    "STRIPE_SECRET_KEY is required when PAYMENTS_PROVIDER=stripe",
  ),
  STRIPE_WEBHOOK_SECRET: optionalString(
    "STRIPE_WEBHOOK_SECRET is required to verify Stripe webhooks",
  ),

  // ── Web app origin (used for payment return URLs) ────────────────────────
  WEB_APP_URL: optionalUrl("WEB_APP_URL must be a valid URL").default(
    "http://localhost:3000",
  ),

  // ── AI Recommendations (optional; endpoint returns 503 when absent) ───────
  NIM_API_KEY: optionalString(),

  // ── Web Push (VAPID) ─────────────────────────────────────────────────────
  // Generate once: node -e "const wp=require('web-push');const k=wp.generateVAPIDKeys();console.log(JSON.stringify(k))"
  VAPID_PUBLIC_KEY: optionalString(),
  VAPID_PRIVATE_KEY: optionalString(),
  VAPID_SUBJECT: z.preprocess(
    emptyToUndefined,
    z.string().optional().default("mailto:admin@telehealth.app"),
  ),

  // ── Session ──────────────────────────────────────────────────────────────
  SESSION_EXPIRY_SECONDS: z.coerce
    .number()
    .min(300)
    .max(2592000)
    .default(604800),

  // ── Data Retention (optional; defaults below) ──────────────────────────────
  RETENTION_NOTIFICATIONS_DAYS: z.coerce.number().min(1).default(90),
  RETENTION_SECURITY_ALERTS_DAYS: z.coerce.number().min(1).default(730),
  RETENTION_AUDIT_LOGS_DAYS: z.coerce.number().min(1).default(2555),
})

export type Env = z.infer<typeof envSchema>

export function validate(config: Record<string, unknown>) {
  const result = envSchema.safeParse(config)
  if (!result.success) {
    logger.error("Invalid API Environment Configuration:")
    logger.error(JSON.stringify(result.error.format(), null, 2))
    throw new Error("Invalid API Environment Configuration")
  }

  const env = result.data

  // Enforce production-required vars
  if (env.NODE_ENV === "production") {
    const missing: string[] = []
    if (!env.RESEND_API_KEY) missing.push("RESEND_API_KEY")
    if (missing.length > 0) {
      throw new Error(
        `Missing required environment variables in production: ${missing.join(", ")}`,
      )
    }
  }

  // Payments coherence: a partially-configured gateway is silently ignored by
  // the payments module, so fail fast instead of shipping a provider that
  // never activates. The rules live with the providers themselves.
  const providerId = env.PAYMENTS_PROVIDER.toLowerCase()
  const providerDefinition = getPaymentProviderDefinition(providerId)
  if (!providerDefinition) {
    throw new Error(
      `Invalid payments configuration: unknown PAYMENTS_PROVIDER "${env.PAYMENTS_PROVIDER}" — available: ${listPaymentProviderIds().join(", ")}`,
    )
  }

  const missingPayments = requiredEnvForProvider(providerId).filter(
    (key) => !env[key as keyof typeof env],
  )
  if (missingPayments.length > 0) {
    throw new Error(
      `Invalid payments configuration: PAYMENTS_PROVIDER=${providerId} requires ${missingPayments.join(", ")}`,
    )
  }

  if (
    env.PAYMENTS_ALLOW_MOCK === "true" &&
    providerDefinition.capabilities.testMode === false
  ) {
    throw new Error(
      `Invalid payments configuration: PAYMENTS_ALLOW_MOCK=true only applies to a test-mode provider (PAYMENTS_PROVIDER=${providerId} is a real gateway)`,
    )
  }

  // OAuth coherence: a partially-configured provider is silently ignored by
  // the auth config (both keys must be present), so fail fast on a bad setup
  // rather than shipping a provider that never activates.
  const brokenOAuth: string[] = []
  if (!!env.GOOGLE_CLIENT_ID !== !!env.GOOGLE_CLIENT_SECRET) {
    brokenOAuth.push("GOOGLE_CLIENT_ID/SECRET must be set together")
  }
  if (!!env.APPLE_CLIENT_ID !== !!env.APPLE_CLIENT_SECRET) {
    brokenOAuth.push("APPLE_CLIENT_ID/SECRET must be set together")
  }
  if (
    env.GOOGLE_REDIRECT_URI &&
    (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET)
  ) {
    brokenOAuth.push("GOOGLE_REDIRECT_URI set without full Google credentials")
  }
  if (
    env.APPLE_REDIRECT_URI &&
    (!env.APPLE_CLIENT_ID || !env.APPLE_CLIENT_SECRET)
  ) {
    brokenOAuth.push("APPLE_REDIRECT_URI set without full Apple credentials")
  }
  if (brokenOAuth.length > 0) {
    throw new Error(`Invalid OAuth configuration: ${brokenOAuth.join("; ")}`)
  }

  return env
}
