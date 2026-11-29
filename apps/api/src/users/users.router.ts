import { Inject } from "@nestjs/common"
import type { Role } from "@workspace/shared/types/user"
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
  RevokeSessionInput,
  UpdateMyProfileInput,
} from "./users.contracts"
import { revokeSessionInput, updateMyProfileInput } from "./users.contracts"
import { UsersService } from "./users.service"

/**
 * tRPC router for the signed-in user's own account. Replaces the REST
 * self-service routes (`/users/me`, `/users/me/sessions`); the avatar upload
 * stays on REST because it is a multipart request.
 */
@Router({ alias: "users" })
export class UsersRouter {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  /** The signed-in user's profile plus the current session metadata. */
  @Query()
  @UseMiddlewares(AuthMiddleware)
  me(@Ctx() ctx: AuthedTrpcContext) {
    return {
      user: ctx.user,
      session: {
        id: ctx.session?.session.id ?? null,
        expiresAt: ctx.session?.session.expiresAt ?? null,
      },
    }
  }

  @Mutation({ input: updateMyProfileInput })
  @UseMiddlewares(AuthMiddleware)
  updateMe(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: UpdateMyProfileInput,
  ) {
    return this.users.updateProfile(
      ctx.user.id,
      ctx.user.id,
      ctx.user.role as Role,
      {
        firstName: input.firstName,
        middleName: input.middleName,
        lastName: input.lastName,
        image: input.image,
      },
    )
  }

  /** Active device sessions for the signed-in user. */
  @Query()
  @UseMiddlewares(AuthMiddleware)
  sessions(@Ctx() ctx: AuthedTrpcContext) {
    return this.users.getActiveSessions(
      ctx.user.id,
      ctx.session?.session.id ?? "",
    )
  }

  @Mutation({ input: revokeSessionInput })
  @UseMiddlewares(AuthMiddleware)
  revokeSession(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: RevokeSessionInput,
  ) {
    return this.users.revokeSession(ctx.user.id, input.id)
  }

  /** Revoke every session except the one making the request. */
  @Mutation()
  @UseMiddlewares(AuthMiddleware)
  revokeOtherSessions(@Ctx() ctx: AuthedTrpcContext) {
    return this.users.revokeOtherSessions(
      ctx.user.id,
      ctx.session?.session.id ?? "",
    )
  }

  /**
   * Deactivate the account. Clinical records are retained; direct
   * identifiers and authentication artifacts are removed.
   */
  @Mutation()
  @UseMiddlewares(AuthMiddleware)
  deleteAccount(@Ctx() ctx: AuthedTrpcContext) {
    return this.users.deleteAccount(ctx.user.id)
  }
}
