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
