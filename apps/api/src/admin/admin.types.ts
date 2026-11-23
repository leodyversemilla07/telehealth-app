import type { Role } from "@workspace/shared/types/user"

/**
 * Shapes returned by the admin console procedures.
 *
 * They are declared explicitly (instead of being inferred from Prisma) so
 * the tRPC contract carries a precise output type — the web client renders
 * these values directly, and an `unknown`/`any` output would silently leak
 * into the UI.
 */

export interface AdminUserRow {
  id: string
  name: string | null
  firstName: string | null
  middleName: string | null
  lastName: string | null
  email: string
  emailVerified: boolean
  mobile: string | null
  mobileVerified: boolean
  preferredLang: "FILIPINO" | "ENGLISH"
  image: string | null
  role: Role
  banned: boolean
  banReason: string | null
  banExpires: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface AdminUserList {
  items: AdminUserRow[]
  total: number
  limit: number
  offset: number
  /** Role facets for the current search term; ignores the selected role. */
  roleCounts: Record<Role, number>
}

export interface AdminDashboardStats {
  totalUsers: number
  totalDoctors: number
  totalPatients: number
  totalAppointments: number
  pendingDoctors: number
  approvedDoctors: number
  bannedUsers: number
  recentAppointments: Array<{
    id: string
    status: string
    startTime: Date
    patient: { name: string | null }
    doctor: { user: { name: string | null } }
  }>
}

export interface AdminReports {
  appointmentsByStatus: Array<{ status: string; count: number }>
  appointmentsByType: Array<{ type: string; count: number }>
  usersByRole: Array<{ role: string; count: number }>
  auditLogsByAction: Array<{ action: string; count: number }>
  recentAuditLogs: Array<{
    id: string
    action: string
    actorId: string
    actorEmail: string
    targetId: string | null
    targetEmail: string | null
    reason: string | null
    timestamp: Date
  }>
  /** Total audit events in the selected range. */
  auditLogCount: number
  totalAppointments: number
  completedAppointments: number
  cancelledAppointments: number
  completionRate: number
  cancellationRate: number
}
