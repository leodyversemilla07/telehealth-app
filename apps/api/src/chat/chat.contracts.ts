import { z } from "zod"

/**
 * Chat contracts. Message size is bounded by the retired REST DTO
 * (`MaxLength(5000)`), and the conversation window is capped at 200
 * messages like the REST query parameter did.
 */
export const sendMessageInput = z.object({
  receiverId: z.string().min(1, "receiverId is required"),
  content: z
    .string()
    .min(1, "Message cannot be empty")
    .max(5000, "Message is too long"),
  appointmentId: z.string().min(1).optional(),
})

export const conversationInput = z.object({
  otherUserId: z.string().min(1, "otherUserId is required"),
  limit: z.number().int().min(1).max(200).optional(),
})

export const markAsReadInput = z.object({
  senderId: z.string().min(1, "senderId is required"),
})

export type SendMessageInput = z.infer<typeof sendMessageInput>
export type ConversationInput = z.infer<typeof conversationInput>
export type MarkAsReadInput = z.infer<typeof markAsReadInput>
