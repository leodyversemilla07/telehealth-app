import { Inject } from "@nestjs/common"
import {
  Ctx,
  Input,
  Mutation,
  Query,
  Router,
  UseMiddlewares,
} from "nestjs-trpc"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware"
import { RolesMiddleware } from "../trpc/middlewares/roles.middleware"
import type {
  ConversationInput,
  MarkAsReadInput,
  SendMessageInput,
} from "./chat.contracts"
import {
  conversationInput,
  markAsReadInput,
  sendMessageInput,
} from "./chat.contracts"
import { ChatService } from "./chat.service"

/**
 * tRPC router for direct messages. Replaces the REST `/chat` routes.
 * Patient and doctor only, mirroring the retired controller's
 * `@Roles(["PATIENT", "DOCTOR"])`.
 *
 * Real-time delivery still runs over Socket.IO; these procedures are the
 * request/response surface used to seed and refresh the conversations.
 */
@Router({ alias: "chat" })
export class ChatRouter {
  constructor(@Inject(ChatService) private readonly chat: ChatService) {}

  /** Every conversation of the signed-in user, newest activity first. */
  @Query({ meta: { roles: ["PATIENT", "DOCTOR"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  conversations(@Ctx() ctx: AuthedTrpcContext) {
    return this.chat.getConversations(ctx.user.id)
  }

  /** Messages exchanged with one other user. */
  @Query({ input: conversationInput, meta: { roles: ["PATIENT", "DOCTOR"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  conversation(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: ConversationInput,
  ) {
    return this.chat.getConversation(
      ctx.user.id,
      input.otherUserId,
      Math.min(input.limit ?? 50, 200),
    )
  }

  /** Potential contacts, derived from the user's appointments. */
  @Query({ meta: { roles: ["PATIENT", "DOCTOR"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  contacts(@Ctx() ctx: AuthedTrpcContext) {
    return this.chat.getContacts(ctx.user.id)
  }

  /** Number of unread messages. */
  @Query({ meta: { roles: ["PATIENT", "DOCTOR"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  unreadCount(@Ctx() ctx: AuthedTrpcContext) {
    return this.chat.getUnreadCount(ctx.user.id)
  }

  /** Send a message to another user. */
  @Mutation({ input: sendMessageInput, meta: { roles: ["PATIENT", "DOCTOR"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  send(@Ctx() ctx: AuthedTrpcContext, @Input() input: SendMessageInput) {
    return this.chat.sendMessage(
      ctx.user.id,
      input.receiverId,
      input.content,
      input.appointmentId,
    )
  }

  /** Mark every message from one sender as read. */
  @Mutation({ input: markAsReadInput, meta: { roles: ["PATIENT", "DOCTOR"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  markAsRead(@Ctx() ctx: AuthedTrpcContext, @Input() input: MarkAsReadInput) {
    return this.chat.markAsRead(ctx.user.id, input.senderId)
  }
}
