"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useRef } from "react"
import { type Socket, io as socketIO } from "socket.io-client"
import { createLogger } from "@/lib/logger"
import { useTRPC } from "@/lib/trpc/client"

const log = createLogger("NotificationSocket")

// ─── Types ──────────────────────────────────────────────────────────────────

export interface Notification {
  id: string
  title: string
  body: string | null
  url: string | null
  isRead: boolean
  readAt: string | null
  createdAt: string
}

// ─── Queries ────────────────────────────────────────────────────────────────

export function useNotifications() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.notifications.list.queryOptions({}),
  })
}

export function useNotificationPreferences() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.notifications.preferences.queryOptions(),
  })
}

export function useUnreadCount() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.notifications.unreadCount.queryOptions(),
    refetchInterval: 30_000, // poll every 30s as fallback
    refetchIntervalInBackground: false, // stop polling when tab is hidden
  })
}

// ─── Mutations ──────────────────────────────────────────────────────────────

export function useUpdateNotificationPreferences() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.notifications.updatePreferences.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.notifications.preferences.queryKey(),
      })
    },
  })
}

export function useMarkAsRead() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.notifications.markAsRead.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.notifications.list.queryKey({}),
      })
      queryClient.invalidateQueries({
        queryKey: trpc.notifications.unreadCount.queryKey(),
      })
    },
  })
}

export function useMarkAllAsRead() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.notifications.markAllRead.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.notifications.list.queryKey({}),
      })
      queryClient.invalidateQueries({
        queryKey: trpc.notifications.unreadCount.queryKey(),
      })
    },
  })
}

// ─── Socket.io Hook ────────────────────────────────────────────────────────

export function useNotificationSocket(enabled = true) {
  const queryClient = useQueryClient()
  const trpc = useTRPC()
  const socketRef = useRef<Socket | null>(null)

  const invalidateAll = useCallback(() => {
    queryClient.invalidateQueries({
      queryKey: trpc.notifications.list.queryKey({}),
    })
    queryClient.invalidateQueries({
      queryKey: trpc.notifications.unreadCount.queryKey(),
    })
  }, [queryClient, trpc])

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return

    // Same-origin through the Next.js/nginx proxy, so the session cookie
    // authenticates the socket just like the chat socket. Avoid exchanging
    // the session for a bearer token the gateway does not accept.
    const socket = socketIO(window.location.origin, {
      withCredentials: true,
      transports: ["polling", "websocket"],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30000,
    })
    socketRef.current = socket

    const onNotification = () => {
      invalidateAll()
    }
    const onConnectError = (err: Error) => {
      log.warn("connection error:", err.message)
    }

    socket.on("notification", onNotification)
    socket.on("connect_error", onConnectError)

    return () => {
      socket.off("notification", onNotification)
      socket.off("connect_error", onConnectError)
      socket.disconnect()
      socketRef.current = null
    }
  }, [enabled, invalidateAll])
}
