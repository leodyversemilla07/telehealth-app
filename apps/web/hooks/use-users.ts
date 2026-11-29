"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTRPC } from "@/lib/trpc/client"

/**
 * Self-service account hooks (profile, sessions, security alerts).
 *
 * These replace the REST calls to `/users/me`, `/users/me/sessions` and
 * `/users/me/security-alerts`. The avatar upload stays on REST because it
 * uploads a multipart file.
 */

export function useCurrentUser() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.users.me.queryOptions(),
  })
}

export function useUpdateMyProfile() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.users.updateMe.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.users.me.queryKey(),
      })
    },
  })
}

export function useMySessions() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.users.sessions.queryOptions(),
  })
}

export function useRevokeSession() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.users.revokeSession.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.users.sessions.queryKey(),
      })
    },
  })
}

export function useRevokeOtherSessions() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.users.revokeOtherSessions.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.users.sessions.queryKey(),
      })
    },
  })
}

export function useDeleteAccount() {
  const trpc = useTRPC()
  return useMutation({
    ...trpc.users.deleteAccount.mutationOptions(),
  })
}

// ─── Security alerts ───────────────────────────────────────────────────────

export function useSecurityAlerts() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.securityAlerts.list.queryOptions(),
  })
}

export function useMarkAlertsRead() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.securityAlerts.markAllRead.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.securityAlerts.list.queryKey(),
      })
    },
  })
}
