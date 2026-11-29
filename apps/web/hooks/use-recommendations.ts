"use client"

import { useMutation } from "@tanstack/react-query"
import { useTRPC } from "@/lib/trpc/client"

/**
 * AI recommendation hooks (symptom checker + doctor suggestions).
 * Replace the REST calls to `/recommendations` and `/recommendations/symptoms`.
 */

export function useRecommendDoctors() {
  const trpc = useTRPC()
  return useMutation({
    ...trpc.recommendations.recommend.mutationOptions(),
  })
}

export function useCheckSymptoms() {
  const trpc = useTRPC()
  return useMutation({
    ...trpc.recommendations.checkSymptoms.mutationOptions(),
  })
}
