import { z } from "zod"

/**
 * Self-service user contracts. The wire shapes mirror the retired REST DTO
 * (`users/dto/update-profile.dto.ts`): optional name parts (the server
 * recomputes the canonical `name`) and an optional avatar URL.
 */
export const updateMyProfileInput = z.object({
  firstName: z.string().trim().max(100).optional(),
  middleName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
  image: z.string().url().optional(),
})

export const revokeSessionInput = z.object({
  id: z.string().min(1, "session id is required"),
})

export type UpdateMyProfileInput = z.infer<typeof updateMyProfileInput>
export type RevokeSessionInput = z.infer<typeof revokeSessionInput>
