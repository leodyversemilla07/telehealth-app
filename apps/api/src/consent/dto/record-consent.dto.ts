import { IsBoolean, IsIn, IsString, MaxLength } from "class-validator"

// Account-wide preferences a patient may set on their own. The
// appointment-scoped `consultation_data_sharing` consent is deliberately
// absent: it can only be recorded by the booking flow, which links it to the
// appointment and the notice version that was shown to the patient.
const CONSENT_TYPES = [
  "privacy_policy",
  "data_sharing",
  "recording",
  "marketing",
] as const

export class RecordConsentDto {
  @IsString()
  @IsIn(CONSENT_TYPES)
  @MaxLength(64)
  consentType!: (typeof CONSENT_TYPES)[number]

  @IsBoolean()
  granted!: boolean
}
