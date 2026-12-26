import { Injectable } from "@nestjs/common"
import { or } from "@telehealth/db"
import type { Role } from "@workspace/shared/types/user"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { CacheService } from "../common/cache/cache.service"
import { parsePhtDateRange } from "../common/utils/date-range.util"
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
      totalUsersResult,
      totalDoctorsResult,
      totalPatientsResult,
      totalAppointmentsResult,
      pendingDoctorsResult,
      approvedDoctorsResult,
      bannedUsersResult,
      recentAppointments,
    ] = await Promise.all([
      this.prisma.orm.public.User.aggregate((a) => ({ count: a.count() })),
      this.prisma.orm.public.DoctorProfile.aggregate((a) => ({
        count: a.count(),
      })),
      this.prisma.orm.public.User.where((user) =>
        or(user.role.eq("PATIENT"), user.role.isNull()),
      ).aggregate((a) => ({ count: a.count() })),
      this.prisma.orm.public.Appointment.aggregate((a) => ({
        count: a.count(),
      })),
      this.prisma.orm.public.DoctorProfile.where({
        isApproved: false,
      }).aggregate((a) => ({ count: a.count() })),
      this.prisma.orm.public.DoctorProfile.where({
        isApproved: true,
      }).aggregate((a) => ({ count: a.count() })),
      this.prisma.orm.public.User.where({ banned: true }).aggregate((a) => ({
        count: a.count(),
      })),
      this.prisma.orm.public.Appointment.orderBy((appointment) =>
        appointment.createdAt.desc(),
      )
        .limit(5)
        .include("patient", (patient) => patient.select("name"))
        .include("doctor", (doctor) =>
          doctor.select("id").include("user", (user) => user.select("name")),
        )
        .all(),
    ])

    const stats = {
      totalUsers: totalUsersResult.count,
      totalDoctors: totalDoctorsResult.count,
      totalPatients: totalPatientsResult.count,
      totalAppointments: totalAppointmentsResult.count,
      pendingDoctors: pendingDoctorsResult.count,
      approvedDoctors: approvedDoctorsResult.count,
      bannedUsers: bannedUsersResult.count,
      recentAppointments: recentAppointments.map((appointment) => ({
        id: appointment.id,
        status: appointment.status,
        startTime: appointment.startTime,
        patient: { name: appointment.patient?.name ?? null },
        doctor: {
          user: { name: appointment.doctor?.user?.name ?? null },
        },
      })),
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
    const hasRange = range.gte !== undefined || range.lt !== undefined

    const appointments = () => {
      let collection = this.prisma.orm.public.Appointment
      if (range.gte) {
        const gte = range.gte
        collection = collection.where((appointment) =>
          appointment.startTime.gte(gte),
        )
      }
      if (range.lt) {
        const lt = range.lt
        collection = collection.where((appointment) =>
          appointment.startTime.lt(lt),
        )
      }
      return collection
    }
    const auditLogs = () => {
      let collection = this.prisma.orm.public.AuditLog
      if (range.gte) {
        const gte = range.gte
        collection = collection.where((log) => log.timestamp.gte(gte))
      }
      if (range.lt) {
        const lt = range.lt
        collection = collection.where((log) => log.timestamp.lt(lt))
      }
      return collection
    }
    const completedAppointmentsQuery = () =>
      hasRange
        ? appointments().where({ status: "COMPLETED" })
        : this.prisma.orm.public.Appointment.where({ status: "COMPLETED" })
    const cancelledAppointmentsQuery = () =>
      hasRange
        ? appointments().where({ status: "CANCELLED" })
        : this.prisma.orm.public.Appointment.where({ status: "CANCELLED" })

    const [
      appointmentsByStatus,
      appointmentsByType,
      usersByRole,
      auditLogsByActionRaw,
      recentAuditLogs,
      auditLogCountResult,
      totalAppointmentsResult,
      completedAppointmentsResult,
      cancelledAppointmentsResult,
    ] = await Promise.all([
      appointments()
        .groupBy("status")
        .aggregate((a) => ({ count: a.count() })),
      appointments()
        .groupBy("type")
        .aggregate((a) => ({ count: a.count() })),
      // Role counts are a platform-wide snapshot — they are not scoped by
      // the appointment/audit window.
      this.prisma.orm.public.User.groupBy("role").aggregate((a) => ({
        count: a.count(),
      })),
      auditLogs()
        .groupBy("action")
        .aggregate((a) => ({ count: a.count() })),
      auditLogs()
        .orderBy((log) => log.timestamp.desc())
        .limit(20)
        .all(),
      auditLogs().aggregate((a) => ({ count: a.count() })),
      appointments().aggregate((a) => ({ count: a.count() })),
      completedAppointmentsQuery().aggregate((a) => ({ count: a.count() })),
      cancelledAppointmentsQuery().aggregate((a) => ({ count: a.count() })),
    ])

    const auditLogsByAction = [...auditLogsByActionRaw]
      .sort((a, b) => b.count - a.count)
      .map((row) => ({ action: row.action, count: row.count }))
    const totalAppointments = totalAppointmentsResult.count
    const completedAppointments = completedAppointmentsResult.count
    const cancelledAppointments = cancelledAppointmentsResult.count

    const roleCounts = new Map<string, number>()
    for (const { role, count } of usersByRole) {
      const label = role ?? "PATIENT"
      roleCounts.set(label, (roleCounts.get(label) ?? 0) + count)
    }

    const reports: AdminReports = {
      appointmentsByStatus: appointmentsByStatus.map((s) => ({
        status: s.status,
        count: s.count,
      })),
      appointmentsByType: appointmentsByType.map((t) => ({
        type: t.type,
        count: t.count,
      })),
      usersByRole: Array.from(roleCounts, ([role, count]) => ({ role, count })),
      auditLogsByAction,
      recentAuditLogs,
      auditLogCount: auditLogCountResult.count,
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
