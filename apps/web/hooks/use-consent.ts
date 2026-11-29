"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CONSULTATION_DATA_SHARING_CONSENT_TYPE } from "@workspace/shared/constants/consent"
import { toDate } from "@/lib/dates"
import { useTRPC } from "@/lib/trpc/client"
import type { RouterOutputs } from "@/lib/trpc/types"

/**
 * A consent record as returned by the API. The tRPC transformer keeps
 * `createdAt` as a Date on the client.
 */
export type ConsentLog = RouterOutputs["consent"]["list"][number]

const CONSENT_TYPES = [
  {
    id: "privacy_policy",
    label: "Privacy Policy",
    description: "Agree to the processing of your personal data",
  },
  {
    id: "data_sharing",
    label: "Data Sharing",
    description:
      "Share medical data with healthcare providers for treatment, diagnosis, and care coordination",
  },
  {
    id: "recording",
    label: "Consultation Recording",
    description:
      "Allow recording of video/audio consultations for medical documentation and quality assurance",
  },
  {
    id: "marketing",
    label: "Marketing Communications",
    description:
      "Receive promotional materials, health tips, and platform updates via email or SMS",
  },
] as const

export type ConsentType = (typeof CONSENT_TYPES)[number]["id"]

/**
 * Labels for consent records shown in history. Appointment-scoped consent is
 * intentionally not a toggleable account-wide preference.
 */
export const CONSENT_HISTORY_LABELS: Record<string, string> = {
  privacy_policy: "Privacy Policy",
  data_sharing: "Data Sharing",
  recording: "Consultation Recording",
  marketing: "Marketing Communications",
  [CONSULTATION_DATA_SHARING_CONSENT_TYPE]: "Consultation Data Sharing",
}

export function useConsentLogs() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.consent.list.queryOptions(),
  })
}

export function useRecordConsent() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.consent.record.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.consent.list.queryKey(),
      })
    },
  })
}

/**
 * Withdraw the consultation data-sharing consent of an upcoming appointment.
 *
 * The consultation cannot take place without the consent, so the API
 * cancels the appointment together with the revocation.
 */
export function useRevokeAppointmentConsent() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.consent.revokeForAppointment.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.consent.list.queryKey(),
      })
      queryClient.invalidateQueries({
        queryKey: trpc.appointments.findMine.queryKey(),
      })
    },
  })
}

/** The consent history as a downloadable file (JSON or CSV). */
export function useConsentExport(format: "json" | "csv" = "json") {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.consent.export.queryOptions({ format }),
    enabled: false,
    staleTime: 0,
    gcTime: 0,
  })
}

/**
 * Get the latest status for each consent type from the logs.
 * Returns a map of consentType → granted boolean, defaulting to false.
 */
export function useConsentStatus() {
  const { data: logs = [] } = useConsentLogs()

  const status: Record<string, boolean> = {}
  for (const type of CONSENT_TYPES) {
    const latest = logs
      .filter((log) => log.consentType === type.id)
      .sort(
        (a, b) =>
          toDate(b, "createdAt").getTime() - toDate(a, "createdAt").getTime(),
      )[0]
    status[type.id] = latest?.granted ?? false
  }

  return status
}

export { CONSENT_TYPES }
