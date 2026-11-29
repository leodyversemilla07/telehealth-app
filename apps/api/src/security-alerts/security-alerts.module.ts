import { Module } from "@nestjs/common"
import { TrpcModule } from "../trpc/trpc.module"
import { SecurityAlertsRouter } from "./security-alerts.router"
import { SecurityAlertsService } from "./security-alerts.service"

@Module({
  imports: [TrpcModule],
  providers: [SecurityAlertsService, SecurityAlertsRouter],
  exports: [SecurityAlertsService],
})
export class SecurityAlertsModule {}
