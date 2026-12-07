import { createTelehealthAuthClient } from "@telehealth/auth/client"
import { env } from "@/lib/env"

export const authClient = createTelehealthAuthClient(env.NEXT_PUBLIC_API_URL)

/**
 * Sign in with a social OAuth provider.
 *
 * Redirects the browser to the provider's OAuth consent page and, on
 * success, back to `callbackURL` (relative paths resolve against the current
 * origin). Defaults to the patient dashboard, whose layout bounces doctors
 * and admins to their own dashboards once the session loads.
 *
 * Returns Better Auth's `{ data, error }` result so callers can surface
 * failures instead of failing silently.
 */
export async function signInWithSocial(
  provider: "apple" | "google",
  callbackURL = "/patient/dashboard",
) {
  return authClient.signIn.social({ provider, callbackURL })
}
