import { Inject } from "@nestjs/common"
import {
  Ctx,
  Input,
  Mutation,
  Query,
  Router,
  UseMiddlewares,
} from "nestjs-trpc"
import { AppointmentsService } from "../appointments/appointments.service"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware"
import { RolesMiddleware } from "../trpc/middlewares/roles.middleware"
import type {
  ConsentExportInput,
  RecordConsentInput,
  RevokeAppointmentConsentInput,
} from "./consent.contracts"
import {
  consentExportInput,
  recordConsentInput,
  revokeAppointmentConsentInput,
} from "./consent.contracts"
import { ConsentService } from "./consent.service"

/**
 * tRPC router for consent records. Replaces the REST `/consent` routes.
 *
 * Only the account-wide consent types can be recorded here; the
 * appointment-scoped consultation consent is written by the booking flow,
 * which owns the appointment link and the notice version.
 */
@Router({ alias: "consent" })
export class ConsentRouter {
  constructor(
    @Inject(ConsentService) private readonly consent: ConsentService,
    @Inject(AppointmentsService)
    private readonly appointments: AppointmentsService,
  ) {}

  /** The signed-in user's consent history, newest first. */
  @Query()
  @UseMiddlewares(AuthMiddleware)
  list(@Ctx() ctx: AuthedTrpcContext) {
    return this.consent.getUserConsents(ctx.user.id)
  }

  /** Record an account-wide consent decision. */
  @Mutation({ input: recordConsentInput })
  @UseMiddlewares(AuthMiddleware)
  record(@Ctx() ctx: AuthedTrpcContext, @Input() input: RecordConsentInput) {
    return this.consent.recordConsent(
      ctx.user.id,
      input.consentType,
      input.granted,
      ctx.req?.ip,
    )
  }

  /**
   * Export the consent history as a file (JSON or CSV).
   *
   * The patient can hand the file to a regulator or keep it for their own
   * records; only their own entries are exported.
   */
  @Query({ input: consentExportInput })
  @UseMiddlewares(AuthMiddleware)
  export(@Ctx() ctx: AuthedTrpcContext, @Input() input: ConsentExportInput) {
    return this.consent.exportHistory(ctx.user.id, input.format)
  }

  /**
   * Withdraw the consultation data-sharing consent of an upcoming
   * appointment. The consultation cannot take place without it, so the
   * appointment is cancelled together with the revocation.
   */
  @Mutation({
    input: revokeAppointmentConsentInput,
    meta: { roles: ["PATIENT"] },
  })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  async revokeForAppointment(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: RevokeAppointmentConsentInput,
  ) {
    const revoked = await this.appointments.revokeConsultationConsent(
      input.appointmentId,
      ctx.user.id,
      ctx.req?.ip,
    )
    return {
      id: revoked.id,
      status: revoked.status,
      startTime: revoked.startTime,
      cancelledAt: revoked.updatedAt,
    }
  }
}
