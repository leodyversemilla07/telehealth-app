import { Injectable } from "@nestjs/common"
import type { Role } from "@workspace/shared/types/user"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { CacheService } from "../common/cache/cache.service"
import { DoctorsService } from "../doctors/doctors.service"
import { PrismaService } from "../prisma/prisma.service"
import { UsersService } from "../users/users.service"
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

  async listUsers(limit?: number, offset?: number): Promise<AdminUserList> {
    return this.usersService.findAll(limit, offset)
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

  async listAllDoctors(limit?: number, offset?: number) {
    return this.doctorsService.findAll(limit, offset)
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

  async getReports(): Promise<AdminReports> {
    const cached = await this.cache.get<AdminReports>("admin:reports")
    if (cached) return cached

    const [
      appointmentsByStatus,
      appointmentsByType,
      usersByRole,
      auditLogsByAction,
      recentAuditLogs,
      totalAppointments,
      completedAppointments,
      cancelledAppointments,
    ] = await Promise.all([
      this.prisma.appointment.groupBy({
        by: ["status"],
        _count: { id: true },
      }),
      this.prisma.appointment.groupBy({
        by: ["type"],
        _count: { id: true },
      }),
      this.prisma.user.groupBy({
        by: ["role"],
        _count: { id: true },
      }),
      this.prisma.auditLog.groupBy({
        by: ["action"],
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
      }),
      this.prisma.auditLog.findMany({
        take: 20,
        orderBy: { timestamp: "desc" },
      }),
      this.prisma.appointment.count(),
      this.prisma.appointment.count({ where: { status: "COMPLETED" } }),
      this.prisma.appointment.count({ where: { status: "CANCELLED" } }),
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

    await this.cache.set("admin:reports", reports, 60_000)
    return reports
  }
}
