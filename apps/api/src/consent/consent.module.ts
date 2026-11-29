import { Module } from "@nestjs/common"
import { PrismaModule } from "../prisma/prisma.module"
import { TrpcModule } from "../trpc/trpc.module"
import { ConsentRouter } from "./consent.router"
import { ConsentService } from "./consent.service"

@Module({
  imports: [TrpcModule, PrismaModule],
  providers: [ConsentService, ConsentRouter],
  exports: [ConsentService],
})
export class ConsentModule {}
