import { createHmac } from "node:crypto"
import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
} from "@playwright/test"
import { loadRootEnv } from "@telehealth/env"

// The Playwright test process never loads the workspace-root .env files (only
// the servers it spawns do), so load them before reading the local-dev flags.
loadRootEnv()

/**
 * Shared E2E helpers.
 *
 * Credentials mirror the canonical seed (apps/api/prisma/seed.ts):
 *   admin@example.com / Admin123!
 *   doctor@example.com / Doctor123!
 *   alice@example.com  / Patient123!  (patient)
 *   bob@example.com    / Patient123!  (patient)
 */

export const CREDENTIALS = {
  patient: { email: "alice@example.com", password: "Patient123!" },
  doctor: { email: "doctor@example.com", password: "Doctor123!" },
  admin: { email: "admin@example.com", password: "Admin123!" },
} as const

export const OTHER_PATIENT_CREDENTIALS = {
  email: "bob@example.com",
  password: "Patient123!",
} as const

export type Role = keyof typeof CREDENTIALS

// Mirrors packages/db/prisma/seed.ts — the seeded DOCTOR/ADMIN 2FA secret.
export const E2E_TWO_FACTOR_SECRET = "JBSWY3DPEHPK3PXP"

/**
 * Mirrors AUTH_DISABLE_2FA (see .env.example): when true the seed leaves
 * doctors/admins without 2FA, so sign-in must NOT raise a challenge. CI sets
 * no flag and keeps asserting the full TOTP flow.
 */
const twoFactorEnforcementDisabled = process.env.AUTH_DISABLE_2FA === "true"

/**
 * RFC 6238-style TOTP (SHA-1, 30s step, 6 digits) matching better-auth.
 *
 * better-auth keys the HMAC with the raw UTF-8 bytes of the stored secret
 * string (see @better-auth/utils hmac.mjs — TextEncoder().encode(key)); the
 * base32 form appears only in the otpauth:// QR URI. So we must NOT base32-
 * decode before signing.
 */
export function totp(secret: string): string {
  const key = Buffer.from(secret, "utf8")
  const epochSeconds = Math.floor(Date.now() / 1000)
  // Compute ahead of a window boundary so the server-side verification
  // (1-2s later) doesn't trip on a stale code.
  const counter =
    Math.floor(epochSeconds / 30) + (epochSeconds % 30 >= 27 ? 1 : 0)
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac("sha1", key).update(msg).digest()
  const lastByte = digest.at(-1)
  if (lastByte === undefined) {
    throw new Error("TOTP digest is unexpectedly empty")
  }

  const offset = lastByte & 0x0f
  const bin = digest.readUInt32BE(offset) & 0x7fff_ffff
  return String(bin % 1_000_000).padStart(6, "0")
}

async function submitSignIn(
  page: Page,
  credentials: { email: string; password: string },
): Promise<void> {
  await page.goto("/sign-in")
  await page.getByLabel(/email/i).fill(credentials.email)
  await page.getByLabel("Password", { exact: true }).fill(credentials.password)
  await page.getByRole("button", { name: /sign in/i }).click()
}

/**
 * Sign in with fixture credentials and wait for the expected landing URL.
 * When `twoFactorSecret` is supplied, complete the TOTP challenge using that
 * raw secret (or supply `verificationCode` to exercise backup codes).
 */
export async function loginAsFixtureUser(
  page: Page,
  credentials: { email: string; password: string },
  options: {
    expectedUrl?: RegExp
    twoFactorSecret?: string
    verificationCode?: string
  } = {},
): Promise<void> {
  await submitSignIn(page, credentials)
  if (options.twoFactorSecret || options.verificationCode) {
    const codeInput = page.getByLabel("Security Verification Code")
    await expect(codeInput).toBeVisible({ timeout: 15_000 })
    await codeInput.fill(
      options.verificationCode ?? totp(options.twoFactorSecret ?? ""),
    )
    await page.getByRole("button", { name: /verify code/i }).click()
  }
  await expect(page).toHaveURL(options.expectedUrl ?? /\/patient\/dashboard/, {
    timeout: 15_000,
  })
}

/** Sign out through the sidebar user menu (audited server-side). */
export async function logoutViaUi(page: Page): Promise<void> {
  await page.getByRole("button", { name: /user menu/i }).click()
  await page.getByRole("menuitem", { name: /log out/i }).click()
  await expect(page).toHaveURL(/\/sign-in/, { timeout: 15_000 })
}

/**
 * Decode the base32 `secret` parameter of an otpauth URI back to the raw
 * Better Auth TOTP secret (enable stores the raw string, then base32-encodes
 * it only for display in the URI).
 */
export function rawSecretFromTotpUri(totpUri: string): string {
  const secret = new URL(totpUri).searchParams.get("secret")
  if (!secret) {
    throw new Error("TOTP URI is missing the secret parameter")
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  const bytes: number[] = []
  let buffer = 0
  let bits = 0
  for (const char of secret.toUpperCase().replace(/=+$/, "")) {
    const value = alphabet.indexOf(char)
    if (value === -1) {
      throw new Error(`Invalid base32 character in TOTP URI: ${char}`)
    }
    buffer = (buffer << 5) | value
    bits += 5
    while (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xff)
    }
  }
  return new TextDecoder().decode(Uint8Array.from(bytes))
}

/** Sign in with a seeded account and wait for the role-specific redirect. */
export async function loginAs(page: Page, role: Role): Promise<void> {
  const redirect = {
    patient: /\/patient\/dashboard/,
    doctor: /\/doctor\/dashboard/,
    admin: /\/admin\/dashboard/,
  }[role]

  await submitSignIn(page, CREDENTIALS[role])

  const privileged = role === "doctor" || role === "admin"
  // AUTH_DISABLE_2FA local-dev mode: the seed leaves privileged accounts
  // without 2FA, so better-auth must not raise a challenge — reaching the
  // dashboard in a single hop is the expected behaviour (asserted below).
  const expectChallenge = privileged && !twoFactorEnforcementDisabled

  if (expectChallenge) {
    // 2FA is enforced for doctors/admins — complete the TOTP challenge
    // using the seed's known secret (packages/db/prisma/seed.ts).
    const codeInput = page.getByLabel("Security Verification Code")
    try {
      await expect(codeInput).toBeVisible({ timeout: 15_000 })
    } catch (e) {
      // Diagnostic: capture where the login actually landed so CI failures
      // distinguish a rejected sign-in vs. a missing 2FA challenge vs. a
      // redirect-to-setup (twoFactorEnabled=false).
      let screenshot = ""
      try {
        const p = `test-results/e2e-diagnostic-${role}.png`
        await page.screenshot({ path: p })
        screenshot = `\nScreenshot: ${p}`
      } catch {
        /* ignore */
      }
      const body = ((await page.locator("body").textContent()) ?? "").slice(
        0,
        600,
      )
      throw new Error(
        `2FA challenge UI did not appear for role=${role}.\nURL: ${page.url()}` +
          `\nBODY:\n${body}${screenshot}\nOriginal: ${String(e)}`,
      )
    }
    await codeInput.fill(totp(E2E_TWO_FACTOR_SECRET))
    await page.getByRole("button", { name: /verify code/i }).click()
  }

  await expect(page).toHaveURL(redirect, { timeout: 15_000 })

  if (privileged && twoFactorEnforcementDisabled) {
    // No TOTP step may have appeared anywhere on the way to the dashboard.
    await expect(page.getByLabel("Security Verification Code")).toHaveCount(0)
  }
}

/** Sign in as the seeded second patient (for cross-patient access checks). */
export async function loginAsOtherPatient(page: Page): Promise<void> {
  await submitSignIn(page, OTHER_PATIENT_CREDENTIALS)
  await expect(page).toHaveURL(/\/patient\/dashboard/, { timeout: 15_000 })
}

/**
 * Assert the page title inside <main>. Page headers are CardTitle divs
 * (no heading role), so match text scoped to the main content area.
 */
export async function expectPageTitle(page: Page, name: RegExp): Promise<void> {
  await expect(page.getByRole("main").getByText(name).first()).toBeVisible()
}

type TrpcResponse<T> = {
  result?: { data?: T }
  error?: { message?: string }
}

/**
 * Call a tRPC query through the web app's `/api` proxy, preserving the
 * request context's session cookies.
 */
export async function trpcGet<T>(
  request: APIRequestContext,
  path: string,
  input?: unknown,
): Promise<T> {
  // The API uses a custom Date transformer, so the input is the raw
  // serialized object (not the superjson "json" envelope).
  const query =
    input === undefined
      ? ""
      : `?input=${encodeURIComponent(JSON.stringify(input))}`
  const response = await request.get(`/api/trpc/${path}${query}`)
  const body = (await response.json()) as TrpcResponse<T>
  if (!response.ok() || body.error) {
    throw new Error(
      `${path} failed (${response.status()}): ${body.error?.message ?? "unknown error"}`,
    )
  }
  return body.result?.data as T
}

/** Call a tRPC mutation with the same session and error handling. */
export async function trpcPost<T>(
  request: APIRequestContext,
  path: string,
  input: unknown,
): Promise<T> {
  const response = await request.post(`/api/trpc/${path}`, { data: input })
  const body = (await response.json()) as TrpcResponse<T>
  if (!response.ok() || body.error) {
    throw new Error(
      `${path} failed (${response.status()}): ${body.error?.message ?? "unknown error"}`,
    )
  }
  return body.result?.data as T
}

export type BookableSlot = {
  startTime: string
  endTime: string
  scheduleId: string
}

/** ISO date for a day offset from today in PHT (UTC+8). */
export function phtDateAfter(days: number): string {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
  }).format(new Date())
  const [year, month, day] = today.split("-").map(Number)
  if (!year || !month || !day) {
    throw new Error(`Could not parse the PHT date "${today}"`)
  }
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10)
}

/**
 * Find an open weekday slot at least `minDaysAhead` days ahead in PHT,
 * matching the seeded Mon-Fri availability and leaving enough notice for the
 * patient to cancel it during cleanup (default: 3 days > 24h window).
 */
export async function findFutureSlot(
  request: APIRequestContext,
  doctorId: string,
  minDaysAhead = 3,
  maxDaysAhead = minDaysAhead + 14,
): Promise<BookableSlot> {
  for (let offset = minDaysAhead; offset <= maxDaysAhead; offset++) {
    const date = phtDateAfter(offset)
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
    if (weekday === 0 || weekday === 6) continue

    const slots = await trpcGet<BookableSlot[]>(
      request,
      "availability.getAvailableSlots",
      { doctorId, date },
    )
    const slot = slots[0]
    if (slot) return slot
  }
  throw new Error(
    `No bookable weekday slot found ${minDaysAhead}-${maxDaysAhead} days ahead`,
  )
}

/**
 * Best-effort cleanup for a spec-created appointment: sign in as the patient
 * in a fresh context and cancel it so its slot is released for later runs.
 * Call from `test.afterAll` so it also runs when an earlier serial test fails
 * (and therefore later tests, including in-test cleanup, are skipped).
 */
export async function cancelAppointmentAsPatient(
  browser: Browser,
  appointmentId: string,
): Promise<void> {
  if (!appointmentId) return

  // Mirrors WEB_URL in playwright.config.ts (the browser context created here
  // does not inherit `use.baseURL`).
  const baseURL = process.env.WEB_URL || "http://localhost:3000"
  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  try {
    await loginAs(page, "patient")
    await trpcPost(page.request, "appointments.cancel", { id: appointmentId })
  } catch {
    // Cleanup is best-effort: an already-cancelled appointment conflicts, and
    // a cleanup failure must never mask the test result.
  } finally {
    await context.close()
  }
}
