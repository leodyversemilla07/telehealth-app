"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTRPC } from "@/lib/trpc/client"
import type { RouterOutputs } from "@/lib/trpc/types"

/**
 * Chat hooks.
 *
 * The chat surface moved from REST (`/chat/*`) to the tRPC chat router.
 * Real-time delivery still runs over Socket.IO — these procedures seed and
 * refresh the conversations.
 */

export type ChatMessage = RouterOutputs["chat"]["conversation"][number]
export type Conversation = RouterOutputs["chat"]["conversations"][number]
export type Contact = RouterOutputs["chat"]["contacts"][number]

export function useConversations() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.chat.conversations.queryOptions(),
  })
}

export function useChatMessages(otherUserId: string) {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.chat.conversation.queryOptions(
      { otherUserId },
      { enabled: !!otherUserId },
    ),
    // Socket.io handles real-time delivery; this is a fallback for edge cases
    refetchInterval: 30_000,
    staleTime: 10_000,
  })
}

export function useSendMessage() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.chat.send.mutationOptions(),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: trpc.chat.conversation.queryKey({
          otherUserId: variables.receiverId,
        }),
      })
      queryClient.invalidateQueries({
        queryKey: trpc.chat.conversations.queryKey(),
      })
      queryClient.invalidateQueries({
        queryKey: trpc.chat.unreadCount.queryKey(),
      })
    },
  })
}

export function useMarkAsRead() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  return useMutation({
    ...trpc.chat.markAsRead.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: trpc.chat.conversations.queryKey(),
      })
      queryClient.invalidateQueries({
        queryKey: trpc.chat.unreadCount.queryKey(),
      })
    },
  })
}

export function useContacts() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.chat.contacts.queryOptions(),
  })
}

export function useUnreadCount() {
  const trpc = useTRPC()
  return useQuery({
    ...trpc.chat.unreadCount.queryOptions(),
  })
}
