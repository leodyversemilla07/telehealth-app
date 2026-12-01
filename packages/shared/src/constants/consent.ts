/**
 * Consent constants shared by the API and the web client.
 *
 * They live in their own module (instead of next to the Zod schema) so the
 * browser can import the constants without pulling Zod — and therefore the
 * whole schema barrel — into the client bundle.
 */

/**
 * Version of the patient-facing notice that authorizes a selected doctor to
 * use the patient's information for one consultation.
 *
 * The API only accepts the current version. Bump this value whenever the
 * notice text or the scope of information it authorizes changes so older
 * clients cannot silently reuse stale consent.
 */
export const CONSULTATION_DATA_SHARING_NOTICE_VERSION = "1.0"

/**
 * Consent type stored for appointment-scoped data-sharing acceptance.
 *
 * This is intentionally different from the account-wide `data_sharing`
 * consent used for optional AI processing. Granting consent for one doctor
 * and consultation must never imply permission to send symptoms to an AI
 * provider.
 */
export const CONSULTATION_DATA_SHARING_CONSENT_TYPE =
  "consultation_data_sharing"

/**
 * Version of the patient-facing notice that acknowledges the limits of a
 * remote (video) consultation.
 *
 * The API only accepts the current version. Bump this value whenever the
 * notice text or the scope of what the patient acknowledges changes, so an
 * old acceptance cannot silently cover a new notice.
 */
export const REMOTE_CONSULTATION_NOTICE_VERSION = "1.0"

/**
 * Consent type stored for the appointment-scoped acknowledgement that the
 * patient consents to a remote consultation.
 *
 * This is deliberately separate from the data-sharing consent: agreeing to
 * share information with a doctor is not the same decision as agreeing to
 * be examined and treated over video.
 */
export const REMOTE_CONSULTATION_CONSENT_TYPE = "remote_consultation"

/**
 * The patient-facing notice behind {@link REMOTE_CONSULTATION_NOTICE_VERSION}.
 *
 * It lives next to its version so the version always resolves to the exact
 * text the patient saw, and so a reviewer can approve the wording as part
 * of the regulatory review.
 */
export const REMOTE_CONSULTATION_NOTICE_TEXT = [
  "I understand that this consultation is conducted remotely over a secure video call.",
  "I understand that a video consultation cannot replace an in-person examination, and that the doctor may ask me to seek in-person or emergency care.",
  "I understand that I should be in a private place with a stable internet connection, and that I can cancel or withdraw consent at any time.",
].join(" ")
