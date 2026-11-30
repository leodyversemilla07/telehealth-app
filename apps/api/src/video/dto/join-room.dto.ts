import { z } from "zod"

/**
 * Body of the LiveKit token endpoints (`POST /api/video/join` and
 * `/end`): the appointment whose room is being joined or closed.
 */
export const joinRoomSchema = z
  .object({
    appointmentId: z.string().min(1),
  })
  .strict()

export type JoinRoomDto = z.infer<typeof joinRoomSchema>
