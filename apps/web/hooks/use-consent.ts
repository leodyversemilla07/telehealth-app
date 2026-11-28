"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CONSULTATION_DATA_SHARING_CONSENT_TYPE } from "@workspace/shared"
import { apiClient } from "@/lib/api-client"
import { toDate } from "@/lib/dates"

export interface ConsentLog {
  id: string
  userId: string
  consentType: string
  granted: boolean
  appointmentId: string | null
  policyVersion: string | null
  ipAddress: string | null
  createdAt: string
}

export const consentKeys = {
  all: ["consent"] as const,
  logs: () => [...consentKeys.all, "logs"] as const,
}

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
  return useQuery({
    queryKey: consentKeys.logs(),
    queryFn: () => apiClient.get<ConsentLog[]>("/consent"),
  })
}

export function useRecordConsent() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: { consentType: ConsentType; granted: boolean }) =>
      apiClient.post<ConsentLog, typeof data>("/consent", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: consentKeys.logs() })
    },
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
