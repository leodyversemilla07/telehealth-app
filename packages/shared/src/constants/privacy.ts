/**
 * The privacy policy the application serves.
 *
 * The version is written onto the user's account when they accept the
 * policy (`privacyPolicyAcceptedVersion`), so the constant and the
 * document the patient actually read must move together. Keeping both
 * here makes it possible to check one against the other: the page
 * renders the version and the date from this file.
 */
export const CURRENT_PRIVACY_POLICY_VERSION = "1.0"

/** The date the versioned privacy policy was last updated. */
export const PRIVACY_POLICY_LAST_UPDATED = "August 2026"
