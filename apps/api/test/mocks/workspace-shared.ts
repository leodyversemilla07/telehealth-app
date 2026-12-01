import { z } from "zod"

// Jest stand-in for the `@workspace/shared` package.
//
// The real package is a workspace dependency, but it is published as
// compiled ESM under `dist/`. Re-exporting the actual implementation (rather
// than hand-writing stubs) keeps the mock faithful: a test that passes
// against the mock is testing the same PHT/date math that ships.
//
// `dateTransformer` stays hand-written because it is a serialiser hook, not
// data — the identity implementation keeps tRPC payloads untouched in tests.
export * from "@workspace/shared/utils/pht.util"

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

export const REMOTE_CONSULTATION_NOTICE_VERSION = "1.0"

export const REMOTE_CONSULTATION_CONSENT_TYPE = "remote_consultation"

export const REMOTE_CONSULTATION_NOTICE_TEXT =
  "I understand that this consultation is conducted remotely over a secure video call."

export const remoteConsultationConsentSchema = z.object({
  granted: z.boolean(),
  version: z.string().min(1).max(32),
})
