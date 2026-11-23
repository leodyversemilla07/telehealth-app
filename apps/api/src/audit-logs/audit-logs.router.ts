import { Inject } from "@nestjs/common"
import { Input, Query, Router, UseMiddlewares } from "nestjs-trpc"
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware"
import { RolesMiddleware } from "../trpc/middlewares/roles.middleware"
import type { AuditLogListInput } from "./audit-logs.contracts"
import { auditLogListInput } from "./audit-logs.contracts"
import { AuditLogsService } from "./audit-logs.service"

/**
 * tRPC router for the admin audit trail (replaces GET /audit-logs):
 * ADMIN-only, paginated, newest first.
 */
@Router({ alias: "auditLogs" })
export class AuditLogsRouter {
  constructor(
    @Inject(AuditLogsService) private readonly auditLogs: AuditLogsService,
  ) {}

  @Query({ input: auditLogListInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  list(@Input() input: AuditLogListInput) {
    return this.auditLogs.getLogs(input.limit ?? 50, input.offset ?? 0, {
      search: input.search,
      from: input.from,
      to: input.to,
    })
  }
}
