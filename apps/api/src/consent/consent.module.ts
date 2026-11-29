import { Module } from "@nestjs/common"
import { AppointmentsModule } from "../appointments/appointments.module"
import { PrismaModule } from "../prisma/prisma.module"
import { TrpcModule } from "../trpc/trpc.module"
import { ConsentRouter } from "./consent.router"
import { ConsentService } from "./consent.service"

@Module({
  // AppointmentsModule owns the revocation (it cancels the appointment and
  // closes its pending payment in the same transaction).
  imports: [TrpcModule, PrismaModule, AppointmentsModule],
  providers: [ConsentService, ConsentRouter],
  exports: [ConsentService],
})
export class ConsentModule {}
