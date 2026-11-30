import { z } from "zod"

/**
 * Input contracts for the payments router.
 *
 * Amounts are never part of an input: the fee always comes from the doctor's
 * listed price on the server.
 */

export const createCheckoutInput = z.object({
  appointmentId: z.string().min(1),
})

export type CreateCheckoutInput = z.infer<typeof createCheckoutInput>

export const paymentIdInput = z.object({
  id: z.string().min(1),
})

export type PaymentIdInput = z.infer<typeof paymentIdInput>

export const listPaymentsInput = z.object({
  status: z
    .enum(["PENDING", "PAID", "FAILED", "REFUNDED", "CANCELLED"])
    .optional(),
  limit: z.number().int().min(1).max(100).optional(),
  offset: z.number().int().min(0).optional(),
})

export type ListPaymentsInput = z.infer<typeof listPaymentsInput>

export const refundPaymentInput = z.object({
  id: z.string().min(1),
  reason: z.string().min(3).max(280),
})

export type RefundPaymentInput = z.infer<typeof refundPaymentInput>

/**
 * Confirm a payment in the local test flow.
 *
 * The reference identifies OUR payment; the provider is irrelevant here.
 */
export const confirmPaymentInput = z.object({
  reference: z.string().min(1),
})

export type ConfirmPaymentInput = z.infer<typeof confirmPaymentInput>
