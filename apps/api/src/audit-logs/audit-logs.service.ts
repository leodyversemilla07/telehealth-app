import { Injectable } from "@nestjs/common"
import { or } from "@telehealth/db"
import { parsePhtDateRange } from "../common/utils/date-range.util"
import { PrismaService } from "../prisma/prisma.service"

/**
 * Filters accepted by the admin audit-log list.
 */
export interface AuditLogFilters {
  /** Case-insensitive partial match on action / actor / target / reason. */
  search?: string
  /** Inclusive start day (YYYY-MM-DD, PHT). */
  from?: string
  /** Inclusive end day (YYYY-MM-DD, PHT). */
  to?: string
}

@Injectable()
export class AuditLogsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Create an audit log entry.
   * Accepts optional pre-resolved emails to avoid extra DB lookups.
   */
  async createLog(
    actorId: string,
    action: string,
    targetId?: string,
    reason?: string,
    actorEmail?: string,
    targetEmail?: string | null,
  ) {
    // Resolve emails only if not provided by caller
    let resolvedActorEmail = actorEmail
    let resolvedTargetEmail = targetEmail

    if (!resolvedActorEmail || (!resolvedTargetEmail && targetId)) {
      const [actor, target] = await Promise.all([
        !resolvedActorEmail
          ? this.prisma.orm.public.User.where({ id: actorId })
              .select("email")
              .first()
          : null,
        targetId && !resolvedTargetEmail
          ? this.prisma.orm.public.User.where({ id: targetId })
              .select("email")
              .first()
          : null,
      ])
      resolvedActorEmail =
        resolvedActorEmail || actor?.email || "unknown@system"
      resolvedTargetEmail = resolvedTargetEmail || target?.email || null
    }

    return this.prisma.orm.public.AuditLog.create({
      action,
      actorId,
      actorEmail: resolvedActorEmail,
      targetId: targetId || null,
      targetEmail: resolvedTargetEmail,
      reason: reason || null,
    })
  }

  async getLogs(limit = 50, offset = 0, filters?: AuditLogFilters) {
    const term = filters?.search?.trim()
    const range = parsePhtDateRange(filters?.from, filters?.to)

    return this.prisma.transaction(async (tx) => {
      let logs = tx.orm.public.AuditLog
      if (term) {
        logs = logs.where((log) =>
          or(
            log.action.ilike(`%${term}%`),
            log.actorEmail.ilike(`%${term}%`),
            log.targetEmail.ilike(`%${term}%`),
            log.reason.ilike(`%${term}%`),
          ),
        )
      }
      if (range.gte) {
        const gte = range.gte
        logs = logs.where((log) => log.timestamp.gte(gte))
      }
      if (range.lt) {
        const lt = range.lt
        logs = logs.where((log) => log.timestamp.lt(lt))
      }

      const items = await logs
        .orderBy((log) => log.timestamp.desc())
        .limit(limit)
        .offset(offset)
        .all()
      const total = (
        await logs.aggregate((a) => ({ count: a.count() }))
      ).count
      return { items, total, limit, offset }
    })
  }
}
