"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTRPC } from "@/lib/trpc/client"
import type { RouterOutputs } from "@/lib/trpc/types"

/** A payment as returned by the admin console. */
export type AdminPayment = RouterOutputs["payments"]["list"][number]

/** Every payment, optionally filtered by status. */
export function useAdminPayments(status?: string) {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.payments.list.queryOptions({
      status: status as
        | "PENDING"
        | "PAID"
        | "FAILED"
        | "REFUNDED"
        | "CANCELLED"
        | undefined,
    }),
  })
}

/** Refund a settled payment through the payment provider. */
export function useRefundPayment() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.payments.refund.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.payments.list.queryKey({}),
      })
    },
  })
}

/**
 * Reconcile a payment with its provider.
 *
 * Gateways usually do not replay missed webhooks, so an operator can ask the
 * provider for the current state of a payment and apply it.
 */
export function useReconcilePayment() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.payments.reconcile.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.payments.list.queryKey({}),
      })
    },
  })
}

/**
 * The payment providers this deployment can use.
 *
 * Exposes the capabilities of every known provider (hosted checkout,
 * refunds, webhooks, test mode) so the console can explain what the active
 * gateway supports.
 */
export function usePaymentProviders() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.payments.providers.queryOptions(),
  })
}
