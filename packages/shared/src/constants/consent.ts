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
