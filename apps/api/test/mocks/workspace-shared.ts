import { z } from "zod"

export const dateTransformer = {
  serialize: (value: unknown) => value,
  deserialize: (value: unknown) => value,
}

export const CONSULTATION_DATA_SHARING_NOTICE_VERSION = "1.0"

export const CONSULTATION_DATA_SHARING_CONSENT_TYPE =
  "consultation_data_sharing"

export const consultationDataSharingConsentSchema = z.object({
  granted: z.boolean(),
  version: z.string().min(1).max(32),
})

export function formatPHTFull(date: Date | string | undefined): string {
  if (!date) return ""
  return typeof date === "string" ? date : date.toISOString()
}
