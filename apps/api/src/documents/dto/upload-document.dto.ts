import { z } from "zod"

export const DOCUMENT_TYPES = [
  "LAB_RESULT",
  "PRESCRIPTION",
  "IMAGING",
  "OTHER",
] as const

export type DocumentType = (typeof DOCUMENT_TYPES)[number]

/**
 * Body of the multipart upload (`POST /api/documents`). The values arrive
 * as strings, so the appointment id is checked as a uuid string and the
 * document type as an optional enum.
 */
export const uploadDocumentSchema = z
  .object({
    appointmentId: z.uuid(),
    type: z.enum(DOCUMENT_TYPES).optional(),
  })
  .strict()

export type UploadDocumentDto = z.infer<typeof uploadDocumentSchema>
