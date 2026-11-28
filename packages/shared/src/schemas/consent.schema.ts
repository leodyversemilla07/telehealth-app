import { z } from "zod"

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
 * Explicit consent captured when a patient books a consultation.
 *
 * The schema accepts `false` and stale versions so the service can return a
 * stable domain error (PRIVACY_CONSENT_REQUIRED) instead of a generic input
 * parsing failure.
 */
export const consultationDataSharingConsentSchema = z.object({
  granted: z.boolean(),
  version: z.string().min(1).max(32),
})

export type ConsultationDataSharingConsentInput = z.infer<
  typeof consultationDataSharingConsentSchema
>
