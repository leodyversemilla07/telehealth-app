import { Module } from "@nestjs/common"
import { TrpcModule } from "../trpc/trpc.module"
import { AuditLogsRouter } from "./audit-logs.router"
import { AuditLogsService } from "./audit-logs.service"

@Module({
  imports: [TrpcModule],
  providers: [AuditLogsService, AuditLogsRouter],
  exports: [AuditLogsService],
})
export class AuditLogsModule {}
