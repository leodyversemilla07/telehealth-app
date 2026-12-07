/**
 * Web-app environment variable validation.
 *
 * NEXT_PUBLIC_API_URL: Client-side API base URL.
 *   - Empty string (default) = same-origin, uses Next.js rewrites to proxy to API
 *   - Set explicitly only if the API is on a different domain (CORS needed)
 *
 * API_URL: Server-only (no NEXT_PUBLIC_ prefix).
 *   - Used by next.config.mjs rewrites to proxy /api/* to the NestJS backend
 *   - Not exposed to the browser
 *   - Local dev: http://localhost:3001
 */

import { createLogger } from "@/lib/logger"

const log = createLogger("Env")

const apiWebUrl = process.env.NEXT_PUBLIC_API_URL
const vapidKey = process.env.NEXT_PUBLIC_VAPID_KEY

if (typeof window === "undefined") {
  if (apiWebUrl === undefined) {
    log.warn('NEXT_PUBLIC_API_URL is not set, using "" (dev default)')
  }
  if (vapidKey === undefined) {
    log.warn('NEXT_PUBLIC_VAPID_KEY is not set, using "" (dev default)')
  }
}

export const env = {
  /**
   * Base URL of the NestJS API.
   * Empty string = same-origin proxy (Next.js rewrites handle it).
   * The trailing slash is stripped.
   */
  NEXT_PUBLIC_API_URL: (apiWebUrl || "").replace(/\/$/, ""),
  /**
   * VAPID public key for Web Push subscriptions.
   * Must match the VAPID_PUBLIC_KEY set in the API .env.
   */
  NEXT_PUBLIC_VAPID_KEY: vapidKey || "",
} as const

export type Env = typeof env

/**
 * Local-development escape hatch (see .env.example): when true, the seed
 * creates admin/doctor accounts WITHOUT 2FA and the API-side gates
 * (AUTH_DISABLE_2FA) are skipped too, so sign-in has no TOTP challenge.
 *
 * Inlined at build time like every NEXT_PUBLIC_ var. Must be set together
 * with AUTH_DISABLE_2FA — the API refuses a half-set pair, and refuses
 * either flag in production.
 */
export const twoFactorEnforcementDisabled =
  process.env.NEXT_PUBLIC_AUTH_DISABLE_2FA === "true"
