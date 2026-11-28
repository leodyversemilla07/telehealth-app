import { z } from "zod"

/**
 * Audit trail query contract. The cap mirrors the retired REST controller,
 * which clamped `limit` to 200.
 */
export const auditLogListInput = z.object({
  limit: z.number().int().min(1).max(200).optional(),
  offset: z.number().int().min(0).optional(),
})

export type AuditLogListInput = z.infer<typeof auditLogListInput>
