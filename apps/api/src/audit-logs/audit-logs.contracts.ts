import { z } from "zod"

/**
 * Audit trail query contract. The cap mirrors the retired REST controller,
 * which clamped `limit` to 200. Search and the inclusive PHT calendar-day
 * range are applied in the database so every event remains reachable.
 */
export const auditLogListInput = z.object({
  limit: z.number().int().min(1).max(200).optional(),
  offset: z.number().int().min(0).optional(),
  search: z.string().trim().max(120).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
})

export type AuditLogListInput = z.infer<typeof auditLogListInput>
