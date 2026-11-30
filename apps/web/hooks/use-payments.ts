"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTRPC } from "@/lib/trpc/client"
import type { RouterOutputs } from "@/lib/trpc/types"

/**
 * A consultation payment as returned by the API.
 *
 * The amount always mirrors the doctor's listed fee — the client never sends
 * an amount, the server derives it from the appointment's doctor.
 */
export type Payment = RouterOutputs["payments"]["myPayments"][number]

/**
 * The active payment provider.
 *
 * Public on purpose: the patient sees which gateway and payment methods
 * they will use before they start a checkout.
 */
export function useActivePaymentProvider() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.payments.activeProvider.queryOptions(),
  })
}

/** The patient's payments, newest first. */
export function useMyPayments() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.payments.myPayments.queryOptions(),
  })
}

/** A single payment (patient, doctor of the appointment, or admin). */
export function usePayment(id: string) {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.payments.byId.queryOptions({ id }),
    enabled: !!id,
  })
}

/**
 * Open a checkout for an appointment.
 *
 * The mutation returns the provider's checkout URL; the caller redirects the
 * patient to it (the mock provider returns an internal page).
 */
export function useCreateCheckout() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.payments.createCheckout.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.payments.myPayments.queryKey(),
      })
    },
  })
}

/**
 * Confirm a payment in the local test flow.
 *
 * The API refuses this procedure when a real gateway is configured, so the
 * button is only rendered for the local test checkout page.
 */
export function useConfirmPayment() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.payments.confirm.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.payments.myPayments.queryKey(),
      })
    },
  })
}
