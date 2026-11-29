import { Module } from "@nestjs/common"
import { ConsentModule } from "../consent/consent.module"
import { PrismaModule } from "../prisma/prisma.module"
import { TrpcModule } from "../trpc/trpc.module"
import { RecommendationsRouter } from "./recommendations.router"
import { RecommendationsService } from "./recommendations.service"

@Module({
  imports: [TrpcModule, ConsentModule, PrismaModule],
  providers: [RecommendationsService, RecommendationsRouter],
  exports: [RecommendationsService],
})
export class RecommendationsModule {}
