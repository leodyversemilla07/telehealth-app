import { Module } from "@nestjs/common"
import { AuditLogsModule } from "../audit-logs/audit-logs.module"
import { DoctorsModule } from "../doctors/doctors.module"
import { PrismaModule } from "../prisma/prisma.module"
import { SecurityAlertsModule } from "../security-alerts/security-alerts.module"
import { TrpcModule } from "../trpc/trpc.module"
import { UsersModule } from "../users/users.module"
import { AdminRouter } from "./admin.router"
import { AdminService } from "./admin.service"

@Module({
  imports: [
    TrpcModule,
    PrismaModule,
    UsersModule,
    DoctorsModule,
    AuditLogsModule,
    SecurityAlertsModule,
  ],
  providers: [AdminService, AdminRouter],
})
export class AdminModule {}
