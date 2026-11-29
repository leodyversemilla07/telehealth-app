import { Module } from "@nestjs/common"
import { NotificationsModule } from "../notifications/notifications.module"
import { PrismaModule } from "../prisma/prisma.module"
import { TrpcModule } from "../trpc/trpc.module"
import { ChatRouter } from "./chat.router"
import { ChatService } from "./chat.service"

@Module({
  imports: [TrpcModule, PrismaModule, NotificationsModule],
  providers: [ChatService, ChatRouter],
  exports: [ChatService],
})
export class ChatModule {}
