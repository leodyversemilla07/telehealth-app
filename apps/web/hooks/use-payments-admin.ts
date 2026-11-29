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
