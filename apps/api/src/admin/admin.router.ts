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
import { RolesMiddleware } from "../trpc/middlewares/roles.middleware"
import type {
  AdminBanUserInput,
  AdminListDoctorsInput,
  AdminListUsersInput,
  AdminRejectDoctorInput,
  AdminReportsInput,
  AdminSetRoleInput,
  AdminTargetIdInput,
  AdminUpdateUserInput,
} from "./admin.contracts"
import {
  adminBanUserInput,
  adminListDoctorsInput,
  adminListUsersInput,
  adminRejectDoctorInput,
  adminReportsInput,
  adminSetRoleInput,
  adminTargetIdInput,
  adminUpdateUserInput,
} from "./admin.contracts"
import { AdminService } from "./admin.service"

/**
 * tRPC router for the admin console (replaces the REST /admin routes):
 * every procedure is ADMIN-only, and the privileged-role rule in
 * RolesMiddleware additionally requires 2FA for an admin session.
 *
 * `ctx.user.id` is the acting admin — it is threaded into every mutating
 * procedure so the audit trail records who performed the action.
 */
@Router({ alias: "admin" })
export class AdminRouter {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}

  // ─── Dashboard & reports ───────────────────────────────────────────────

  @Query({ meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  dashboard() {
    return this.admin.getDashboardStats()
  }

  @Query({ input: adminReportsInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  reports(@Input() input: AdminReportsInput) {
    return this.admin.getReports(input.from, input.to)
  }

  // ─── User management ───────────────────────────────────────────────────

  @Query({ input: adminListUsersInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  listUsers(@Input() input: AdminListUsersInput) {
    return this.admin.listUsers(input.limit, input.offset, {
      search: input.search,
      role: input.role,
    })
  }

  @Query({ input: adminTargetIdInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  getUser(@Input() input: AdminTargetIdInput) {
    return this.admin.getUser(input.id)
  }

  @Mutation({ input: adminUpdateUserInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  updateUser(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: AdminUpdateUserInput,
  ) {
    return this.admin.updateUser(input.id, ctx.user.id, ctx.user.role as Role, {
      name: input.name,
      image: input.image,
    })
  }

  @Mutation({ input: adminBanUserInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  banUser(@Ctx() ctx: AuthedTrpcContext, @Input() input: AdminBanUserInput) {
    return this.admin.banUser(ctx.user.id, input.id, {
      reason: input.reason,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined,
    })
  }

  @Mutation({ input: adminTargetIdInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  unbanUser(@Ctx() ctx: AuthedTrpcContext, @Input() input: AdminTargetIdInput) {
    return this.admin.unbanUser(ctx.user.id, input.id)
  }

  @Mutation({ input: adminSetRoleInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  setRole(@Ctx() ctx: AuthedTrpcContext, @Input() input: AdminSetRoleInput) {
    return this.admin.setRole(ctx.user.id, input.id, input.role)
  }

  // ─── Doctor management ─────────────────────────────────────────────────

  @Query({ input: adminListDoctorsInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  listAllDoctors(@Input() input: AdminListDoctorsInput) {
    return this.admin.listAllDoctors(input.limit, input.offset, {
      search: input.search,
      status: input.status,
    })
  }

  @Mutation({ input: adminTargetIdInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  approveDoctor(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: AdminTargetIdInput,
  ) {
    return this.admin.approveDoctor(input.id, ctx.user.id)
  }

  @Mutation({ input: adminRejectDoctorInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  rejectDoctor(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: AdminRejectDoctorInput,
  ) {
    return this.admin.rejectDoctor(input.id, ctx.user.id, input.reason)
  }

  @Mutation({ input: adminTargetIdInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  verifyDoctor(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: AdminTargetIdInput,
  ) {
    return this.admin.verifyDoctor(input.id, ctx.user.id)
  }

  @Mutation({ input: adminTargetIdInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  unverifyDoctor(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: AdminTargetIdInput,
  ) {
    return this.admin.unverifyDoctor(input.id, ctx.user.id)
  }
}
