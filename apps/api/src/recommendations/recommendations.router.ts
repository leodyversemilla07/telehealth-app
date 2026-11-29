import { Inject } from "@nestjs/common"
import { Ctx, Input, Mutation, Router, UseMiddlewares } from "nestjs-trpc"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware"
import { RolesMiddleware } from "../trpc/middlewares/roles.middleware"
import type { SymptomDescriptionInput } from "./recommendations.contracts"
import { symptomDescriptionInput } from "./recommendations.contracts"
import { RecommendationsService } from "./recommendations.service"

/**
 * tRPC router for the AI symptom checker and doctor recommendations.
 * Replaces the REST `/recommendations` routes. Patient-only, mirroring the
 * retired controller's `@Roles(["PATIENT"])`.
 */
@Router({ alias: "recommendations" })
export class RecommendationsRouter {
  constructor(
    @Inject(RecommendationsService)
    private readonly recommendations: RecommendationsService,
  ) {}

  /** AI doctor recommendations for the described symptoms. */
  @Mutation({ input: symptomDescriptionInput, meta: { roles: ["PATIENT"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  recommend(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: SymptomDescriptionInput,
  ) {
    return this.recommendations.getRecommendation(ctx.user.id, input.symptoms)
  }

  /** Full symptom analysis with care guidance. */
  @Mutation({ input: symptomDescriptionInput, meta: { roles: ["PATIENT"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  checkSymptoms(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: SymptomDescriptionInput,
  ) {
    return this.recommendations.checkSymptoms(ctx.user.id, input.symptoms)
  }
}
