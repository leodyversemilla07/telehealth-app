import { z } from "zod"

/**
 * Browser push subscription payloads (Web Push / VAPID).
 */
export const pushSubscriptionInput = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
  userAgent: z.string().optional(),
})

export const pushUnsubscribeInput = z.object({
  endpoint: z.string().url(),
})

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInput>
export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeInput>
