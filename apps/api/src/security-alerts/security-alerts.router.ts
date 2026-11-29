import { Inject } from "@nestjs/common"
import { Ctx, Mutation, Query, Router, UseMiddlewares } from "nestjs-trpc"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware"
import { SecurityAlertsService } from "./security-alerts.service"

/**
 * tRPC router for the signed-in user's security alerts. Replaces
 * `GET/POST /users/me/security-alerts`.
 */
@Router({ alias: "securityAlerts" })
export class SecurityAlertsRouter {
  constructor(
    @Inject(SecurityAlertsService)
    private readonly alerts: SecurityAlertsService,
  ) {}

  @Query()
  @UseMiddlewares(AuthMiddleware)
  list(@Ctx() ctx: AuthedTrpcContext) {
    return this.alerts.getAlerts(ctx.user.id)
  }

  @Mutation()
  @UseMiddlewares(AuthMiddleware)
  markAllRead(@Ctx() ctx: AuthedTrpcContext) {
    return this.alerts.markAsRead(ctx.user.id)
  }
}
