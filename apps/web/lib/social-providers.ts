/**
 * Social (OAuth) sign-in providers enabled for this deployment.
 *
 * Server-only: reads the same root `.env` variables that `@telehealth/auth`
 * uses to configure Better Auth, so the UI never offers a provider the API
 * cannot complete. Compute the list in a Server Component (a page) and pass
 * it into the client sign-in form as a prop — do not import this module from
 * client components.
 */

export type SocialProvider = "apple" | "google"

export function getEnabledSocialProviders(): SocialProvider[] {
  const providers: SocialProvider[] = []

  if (process.env.APPLE_CLIENT_ID && process.env.APPLE_CLIENT_SECRET) {
    providers.push("apple")
  }
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    providers.push("google")
  }

  return providers
}
