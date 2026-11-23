import { Injectable } from "@nestjs/common"
import type { Prisma } from "@telehealth/db"
import {
  parsePhtDateRange,
  toPrismaDateFilter,
} from "../common/utils/date-range.util"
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
          ? this.prisma.user.findUnique({
              where: { id: actorId },
              select: { email: true },
            })
          : null,
        targetId && !resolvedTargetEmail
          ? this.prisma.user.findUnique({
              where: { id: targetId },
              select: { email: true },
            })
          : null,
      ])
      resolvedActorEmail =
        resolvedActorEmail || actor?.email || "unknown@system"
      resolvedTargetEmail = resolvedTargetEmail || target?.email || null
    }

    return this.prisma.auditLog.create({
      data: {
        action,
        actorId,
        actorEmail: resolvedActorEmail,
        targetId: targetId || null,
        targetEmail: resolvedTargetEmail,
        reason: reason || null,
      },
    })
  }

  async getLogs(limit = 50, offset = 0, filters?: AuditLogFilters) {
    const where: Prisma.AuditLogWhereInput = {}

    const term = filters?.search?.trim()
    if (term) {
      const contains = { contains: term, mode: "insensitive" as const }
      where.OR = [
        { action: contains },
        { actorEmail: contains },
        { targetEmail: contains },
        { reason: contains },
      ]
    }

    const timestampFilter = toPrismaDateFilter(
      parsePhtDateRange(filters?.from, filters?.to),
    )
    if (timestampFilter) where.timestamp = timestampFilter

    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { timestamp: "desc" },
      }),
      this.prisma.auditLog.count({ where }),
    ])
    return { items, total, limit, offset }
  }
}
