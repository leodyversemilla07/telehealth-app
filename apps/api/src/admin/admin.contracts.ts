import { z } from "zod"
import { isIsoDate, paginationInput } from "../trpc/contracts.util"

/**
 * Admin tRPC contracts. The wire shapes mirror the retired REST DTOs so the
 * admin screens keep the same semantics: a user/doctor id plus the action
 * payload.
 */

/** Identifier of the user or doctor profile an admin action targets. */
export const adminTargetIdInput = z.object({
  id: z.string().min(1, "id is required"),
})

/** Search and pagination for the admin user list. */
export const adminListUsersInput = paginationInput.extend({
  search: z.string().trim().max(120).optional(),
  role: z.enum(["PATIENT", "DOCTOR", "ADMIN"]).optional(),
})

/** Search, approval-state filter and pagination for the admin doctor list. */
export const adminListDoctorsInput = paginationInput.extend({
  search: z.string().trim().max(120).optional(),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
})

/** Inclusive PHT calendar-day range for admin reports. */
export const adminReportsInput = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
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
export type AdminListUsersInput = z.infer<typeof adminListUsersInput>
export type AdminListDoctorsInput = z.infer<typeof adminListDoctorsInput>
export type AdminReportsInput = z.infer<typeof adminReportsInput>
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserInput>
export type AdminBanUserInput = z.infer<typeof adminBanUserInput>
export type AdminSetRoleInput = z.infer<typeof adminSetRoleInput>
export type AdminRejectDoctorInput = z.infer<typeof adminRejectDoctorInput>
