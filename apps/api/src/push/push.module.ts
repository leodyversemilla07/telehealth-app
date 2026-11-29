import { Module } from "@nestjs/common"
import { PrismaModule } from "../prisma/prisma.module"
import { TrpcModule } from "../trpc/trpc.module"
import { PushRouter } from "./push.router"
import { PushService } from "./push.service"

@Module({
  imports: [TrpcModule, PrismaModule],
  providers: [PushService, PushRouter],
  exports: [PushService],
})
export class PushModule {}
