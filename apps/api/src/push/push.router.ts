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
import type {
  PushSubscriptionInput,
  PushUnsubscribeInput,
} from "./push.contracts"
import { pushSubscriptionInput, pushUnsubscribeInput } from "./push.contracts"
import { PushService } from "./push.service"

/**
 * tRPC router for Web Push registration. Replaces the REST `/push` routes.
 */
@Router({ alias: "push" })
export class PushRouter {
  constructor(@Inject(PushService) private readonly push: PushService) {}

  /** The VAPID public key the browser needs to subscribe. */
  @Query()
  @UseMiddlewares(AuthMiddleware)
  vapidPublicKey() {
    return { publicKey: this.push.getVapidPublicKey() }
  }

  @Mutation({ input: pushSubscriptionInput })
  @UseMiddlewares(AuthMiddleware)
  subscribe(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: PushSubscriptionInput,
  ) {
    return this.push.subscribe(ctx.user.id, input)
  }

  @Mutation({ input: pushUnsubscribeInput })
  @UseMiddlewares(AuthMiddleware)
  unsubscribe(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: PushUnsubscribeInput,
  ) {
    return this.push.unsubscribe(ctx.user.id, input.endpoint)
  }
}
