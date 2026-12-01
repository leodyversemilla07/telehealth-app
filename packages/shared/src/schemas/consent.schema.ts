import { z } from "zod"
import {
  CONSULTATION_DATA_SHARING_CONSENT_TYPE,
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_CONSENT_TYPE,
  REMOTE_CONSULTATION_NOTICE_TEXT,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "../constants/consent.js"

export {
  CONSULTATION_DATA_SHARING_CONSENT_TYPE,
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_CONSENT_TYPE,
  REMOTE_CONSULTATION_NOTICE_TEXT,
  REMOTE_CONSULTATION_NOTICE_VERSION,
}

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

/**
 * Explicit acknowledgement captured when a patient books a consultation
 * that takes place remotely.
 *
 * The schema accepts `false` and stale versions so the service can return a
 * stable domain error (REMOTE_CONSENT_REQUIRED) instead of a generic input
 * parsing failure.
 */
export const remoteConsultationConsentSchema = z.object({
  granted: z.boolean(),
  version: z.string().min(1).max(32),
})

export type RemoteConsultationConsentInput = z.infer<
  typeof remoteConsultationConsentSchema
>
