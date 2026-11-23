import { Injectable } from "@nestjs/common"
import type { Prisma } from "@telehealth/db"
import type { Role } from "@workspace/shared/types/user"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { CacheService } from "../common/cache/cache.service"
import {
  parsePhtDateRange,
  toPrismaDateFilter,
} from "../common/utils/date-range.util"
import {
  type AdminDoctorFilters,
  DoctorsService,
} from "../doctors/doctors.service"
import { PrismaService } from "../prisma/prisma.service"
import { type AdminUserFilters, UsersService } from "../users/users.service"
import type {
  AdminDashboardStats,
  AdminReports,
  AdminUserList,
} from "./admin.types"

/**
 * AdminService — centralizes admin-only operations.
 * Delegates user/doctor CRUD to existing services and adds
 * dashboard stats that aggregate across modules.
 */
@Injectable()
export class AdminService {
  constructor(
    private readonly usersService: UsersService,
    private readonly doctorsService: DoctorsService,
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly cache: CacheService,
  ) {}

  // ─── User management (delegated) ───────────────────────────────────────

  async listUsers(
    limit?: number,
    offset?: number,
    filters?: AdminUserFilters,
  ): Promise<AdminUserList> {
    return this.usersService.findAll(limit, offset, filters)
  }

  async getUser(id: string) {
    return this.usersService.findById(id)
  }

  async updateUser(
    targetId: string,
    actorId: string,
    actorRole: Role,
    data: { name?: string; image?: string },
  ) {
    return this.usersService.updateProfile(targetId, actorId, actorRole, data)
  }

  async banUser(
    actorId: string,
    targetId: string,
    data: { reason?: string; expiresAt?: Date },
  ) {
    return this.usersService.banUser(actorId, targetId, data)
  }

  async unbanUser(actorId: string, targetId: string) {
    return this.usersService.unbanUser(actorId, targetId)
  }

  async setRole(actorId: string, targetId: string, role: Role) {
    return this.usersService.setRole(actorId, targetId, role)
  }

  // ─── Doctor management (delegated) ─────────────────────────────────────

  async listAllDoctors(
    limit?: number,
    offset?: number,
    filters?: AdminDoctorFilters,
  ) {
    return this.doctorsService.findAll(limit, offset, filters)
  }

  async approveDoctor(id: string, actorId: string) {
    const result = await this.doctorsService.approve(id)
    await this.auditLogs.createLog(actorId, "Approved doctor", id)
    return result
  }

  async rejectDoctor(id: string, actorId: string, reason?: string | null) {
    const result = await this.doctorsService.reject(id, reason)
    await this.auditLogs.createLog(
      actorId,
      `Rejected doctor${reason ? `: ${reason}` : ""}`,
      id,
    )
    return result
  }

  async verifyDoctor(id: string, actorId: string) {
    const result = await this.doctorsService.verify(id)
    await this.auditLogs.createLog(actorId, "Verified doctor credentials", id)
    return result
  }

  async unverifyDoctor(id: string, actorId: string) {
    const result = await this.doctorsService.unverify(id)
    await this.auditLogs.createLog(actorId, "Removed doctor verification", id)
    return result
  }

  // ─── Dashboard stats ───────────────────────────────────────────────────

  async getDashboardStats(): Promise<AdminDashboardStats> {
    const cached = await this.cache.get<AdminDashboardStats>("admin:dashboard")
    if (cached) return cached

    const [
      totalUsers,
      totalDoctors,
      totalPatients,
      totalAppointments,
      pendingDoctors,
      approvedDoctors,
      bannedUsers,
      recentAppointments,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.doctorProfile.count(),
      this.prisma.user.count({ where: { role: "PATIENT" } }),
      this.prisma.appointment.count(),
      this.prisma.doctorProfile.count({ where: { isApproved: false } }),
      this.prisma.doctorProfile.count({ where: { isApproved: true } }),
      this.prisma.user.count({ where: { banned: true } }),
      this.prisma.appointment.findMany({
        take: 5,
        orderBy: { createdAt: "desc" },
        include: {
          patient: { select: { name: true } },
          doctor: {
            select: { user: { select: { name: true } } },
          },
        },
      }),
    ])

    const stats = {
      totalUsers,
      totalDoctors,
      totalPatients,
      totalAppointments,
      pendingDoctors,
      approvedDoctors,
      bannedUsers,
      recentAppointments,
    }

    await this.cache.set("admin:dashboard", stats, 60_000)
    return stats
  }

  // ─── Reports ──────────────────────────────────────────────────────────

  async getReports(from?: string, to?: string): Promise<AdminReports> {
    // The range is part of the cache key: a filtered report must never be
    // served from (or poison) the unfiltered entry.
    const cacheKey = `admin:reports:${from ?? ""}:${to ?? ""}`
    const cached = await this.cache.get<AdminReports>(cacheKey)
    if (cached) return cached

    // Appointment metrics are scoped by the day the appointment starts;
    // audit metrics by when the event was recorded. Both use the PHT
    // calendar days the admin picked.
    const range = parsePhtDateRange(from, to)
    const startTimeFilter = toPrismaDateFilter(range)
    const appointmentWhere: Prisma.AppointmentWhereInput = startTimeFilter
      ? { startTime: startTimeFilter }
      : {}
    const timestampFilter = toPrismaDateFilter(range)
    const auditWhere: Prisma.AuditLogWhereInput = timestampFilter
      ? { timestamp: timestampFilter }
      : {}

    const [
      appointmentsByStatus,
      appointmentsByType,
      usersByRole,
      auditLogsByAction,
      recentAuditLogs,
      auditLogCount,
      totalAppointments,
      completedAppointments,
      cancelledAppointments,
    ] = await Promise.all([
      this.prisma.appointment.groupBy({
        by: ["status"],
        where: appointmentWhere,
        _count: { id: true },
      }),
      this.prisma.appointment.groupBy({
        by: ["type"],
        where: appointmentWhere,
        _count: { id: true },
      }),
      // Role counts are a platform-wide snapshot — they are not scoped by
      // the appointment/audit window.
      this.prisma.user.groupBy({
        by: ["role"],
        _count: { id: true },
      }),
      this.prisma.auditLog.groupBy({
        by: ["action"],
        where: auditWhere,
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
      }),
      this.prisma.auditLog.findMany({
        where: auditWhere,
        take: 20,
        orderBy: { timestamp: "desc" },
      }),
      this.prisma.auditLog.count({ where: auditWhere }),
      this.prisma.appointment.count({ where: appointmentWhere }),
      this.prisma.appointment.count({
        where: { ...appointmentWhere, status: "COMPLETED" },
      }),
      this.prisma.appointment.count({
        where: { ...appointmentWhere, status: "CANCELLED" },
      }),
    ])

    const reports: AdminReports = {
      appointmentsByStatus: appointmentsByStatus.map((s) => ({
        status: s.status,
        count: s._count.id,
      })),
      appointmentsByType: appointmentsByType.map((t) => ({
        type: t.type,
        count: t._count.id,
      })),
      usersByRole: usersByRole.map((r) => ({
        role: r.role,
        count: r._count.id,
      })),
      auditLogsByAction: auditLogsByAction.map((a) => ({
        action: a.action,
        count: a._count.id,
      })),
      recentAuditLogs,
      auditLogCount,
      totalAppointments,
      completedAppointments,
      cancelledAppointments,
      completionRate:
        totalAppointments > 0
          ? Math.round((completedAppointments / totalAppointments) * 100)
          : 0,
      cancellationRate:
        totalAppointments > 0
          ? Math.round((cancelledAppointments / totalAppointments) * 100)
          : 0,
    }

    await this.cache.set(cacheKey, reports, 60_000)
    return reports
  }
}
