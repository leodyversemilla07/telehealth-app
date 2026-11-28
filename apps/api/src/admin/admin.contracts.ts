import { z } from "zod"
import { isIsoDate } from "../trpc/contracts.util"

/**
 * Admin tRPC contracts. The wire shapes mirror the retired REST DTOs so the
 * admin screens keep the same semantics: a user/doctor id plus the action
 * payload.
 */

/** Identifier of the user or doctor profile an admin action targets. */
export const adminTargetIdInput = z.object({
  id: z.string().min(1, "id is required"),
})

/** Admin edit of a user's display name / avatar. */
export const adminUpdateUserInput = z.object({
  id: z.string().min(1, "id is required"),
  name: z.string().trim().min(1).max(100).optional(),
  image: z.string().url().optional(),
})

/** Ban a user, optionally with a reason and an expiry timestamp. */
export const adminBanUserInput = z.object({
  id: z.string().min(1, "id is required"),
  reason: z.string().trim().max(1000).optional(),
  expiresAt: z
    .string()
    .refine(isIsoDate, "expiresAt must be a valid ISO date")
    .optional(),
})

/** Promote or demote a user. Self-service role changes are blocked server-side. */
export const adminSetRoleInput = z.object({
  id: z.string().min(1, "id is required"),
  role: z.enum(["PATIENT", "DOCTOR", "ADMIN"], {
    message: 'role must be "PATIENT", "DOCTOR", or "ADMIN"',
  }),
})

/** Reject (unapprove) a doctor, optionally with a reason. */
export const adminRejectDoctorInput = z.object({
  id: z.string().min(1, "id is required"),
  reason: z.string().trim().max(500).optional(),
})

export type AdminTargetIdInput = z.infer<typeof adminTargetIdInput>
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserInput>
export type AdminBanUserInput = z.infer<typeof adminBanUserInput>
export type AdminSetRoleInput = z.infer<typeof adminSetRoleInput>
export type AdminRejectDoctorInput = z.infer<typeof adminRejectDoctorInput>
