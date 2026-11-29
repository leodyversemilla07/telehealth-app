import { Module } from "@nestjs/common"
import { AuditLogsModule } from "../audit-logs/audit-logs.module"
import { NotificationsModule } from "../notifications/notifications.module"
import { PrismaModule } from "../prisma/prisma.module"
import { SecurityAlertsModule } from "../security-alerts/security-alerts.module"
import { TrpcModule } from "../trpc/trpc.module"
import { UsersController } from "./users.controller"
import { UsersRouter } from "./users.router"
import { UsersService } from "./users.service"

@Module({
  imports: [
    TrpcModule,
    PrismaModule,
    AuditLogsModule,
    SecurityAlertsModule,
    NotificationsModule,
  ],
  // The REST controller stays for the multipart avatar upload only; every
  // other self-service route moved to the tRPC users router.
  controllers: [UsersController],
  providers: [UsersService, UsersRouter],
  exports: [UsersService],
})
export class UsersModule {}
