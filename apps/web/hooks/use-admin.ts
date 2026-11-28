"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTRPC } from "@/lib/trpc/client"

/**
 * Admin console data hooks.
 *
 * The admin screens used to call the REST endpoints (`/admin/*`,
 * `/audit-logs`) through the generic `apiClient`. They now use the typed
 * tRPC procedures, so the client and the server share one contract.
 *
 * Cache invalidation uses the tRPC query keys (`trpc.<router>.<procedure>
 * .queryKey(...)`) instead of hand-written string keys — the tRPC key is
 * `[["admin", "listUsers"], { input }]`, so a custom key like `["users"]`
 * would never match and the list would silently stay stale.
 */

export function useAdminDashboard() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.admin.dashboard.queryOptions(),
  })
}

export function useAdminReports() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.admin.reports.queryOptions(),
  })
}

export function useAdminUsers() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.admin.listUsers.queryOptions({}),
  })
}

export function useAdminDoctors() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.admin.listAllDoctors.queryOptions({}),
  })
}

export function useAuditLogs() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.auditLogs.list.queryOptions({}),
  })
}

// ─── User management ───────────────────────────────────────────────────────

export function useSetUserRole() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.admin.setRole.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.admin.listUsers.queryKey({}),
      })
    },
  })
}

export function useBanUser() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.admin.banUser.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.admin.listUsers.queryKey({}),
      })
    },
  })
}

export function useUnbanUser() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.admin.unbanUser.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.admin.listUsers.queryKey({}),
      })
    },
  })
}

export function useUpdateUser() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.admin.updateUser.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.admin.listUsers.queryKey({}),
      })
    },
  })
}

// ─── Doctor management ─────────────────────────────────────────────────────

export function useApproveDoctor() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.admin.approveDoctor.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.admin.listAllDoctors.queryKey({}),
      })
    },
  })
}

export function useRejectDoctor() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.admin.rejectDoctor.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.admin.listAllDoctors.queryKey({}),
      })
    },
  })
}

export function useSetDoctorVerification() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.admin.verifyDoctor.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.admin.listAllDoctors.queryKey({}),
      })
    },
  })
}

export function useUnverifyDoctor() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation({
    ...trpc.admin.unverifyDoctor.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.admin.listAllDoctors.queryKey({}),
      })
    },
  })
}
