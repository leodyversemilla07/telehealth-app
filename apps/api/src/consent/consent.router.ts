import { Inject } from "@nestjs/common"
import {
  Ctx,
  Input,
  Mutation,
  Query,
  Router,
  UseMiddlewares,
} from "nestjs-trpc"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware"
import type { RecordConsentInput } from "./consent.contracts"
import { recordConsentInput } from "./consent.contracts"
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
}
