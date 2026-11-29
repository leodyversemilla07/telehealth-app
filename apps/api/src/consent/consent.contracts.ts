import { z } from "zod"

/**
 * Account-wide preferences a patient may set on their own. The
 * appointment-scoped `consultation_data_sharing` consent is deliberately
 * absent: it can only be recorded by the booking flow, which links it to the
 * appointment and the notice version that was shown to the patient.
 */
export const ACCOUNT_CONSENT_TYPES = [
  "privacy_policy",
  "data_sharing",
  "recording",
  "marketing",
] as const

export const accountConsentTypeSchema = z.enum(ACCOUNT_CONSENT_TYPES)

export const recordConsentInput = z.object({
  consentType: accountConsentTypeSchema,
  granted: z.boolean(),
})

export type RecordConsentInput = z.infer<typeof recordConsentInput>

/**
 * Revoke the consultation data-sharing consent of one upcoming appointment.
 *
 * The consultation cannot take place without the consent, so the
 * appointment is cancelled together with the revocation.
 */
export const revokeAppointmentConsentInput = z.object({
  appointmentId: z.string().min(1),
})

export type RevokeAppointmentConsentInput = z.infer<
  typeof revokeAppointmentConsentInput
>

/** File formats the consent history can be exported in. */
export const CONSENT_EXPORT_FORMATS = ["json", "csv"] as const

export const consentExportInput = z.object({
  format: z.enum(CONSENT_EXPORT_FORMATS).default("json"),
})

export type ConsentExportInput = z.infer<typeof consentExportInput>

/** The exported file plus the metadata the browser needs to save it. */
export const consentExportOutput = z.object({
  filename: z.string(),
  mimeType: z.string(),
  content: z.string(),
  recordCount: z.number().int().nonnegative(),
  generatedAt: z.string(),
})

export type ConsentExportOutput = z.infer<typeof consentExportOutput>
