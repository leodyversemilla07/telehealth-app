import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common"
import { and, or } from "@telehealth/db"
import type { Role } from "@workspace/shared/types/user"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { SocketService } from "../notifications/socket.service"
import { PrismaService } from "../prisma/prisma.service"
import { SecurityAlertsService } from "../security-alerts/security-alerts.service"
import { StorageService } from "../storage/storage.service"

/**
 * Filters accepted by the admin user list.
 */
export interface AdminUserFilters {
  /** Case-insensitive partial match on name / email. */
  search?: string
  /** Restrict the result to a single role. */
  role?: Role
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly alertsService: SecurityAlertsService,
    private readonly socket: SocketService,
    private readonly storage: StorageService,
  ) {}

  /**
   * Fetch users for the admin list.
   *
   * Search and role filtering run in the database: the admin portal has to
   * be able to reach every account, not just the first page of them.
   * `roleCounts` is a facet over the search term only (it ignores the
   * selected role) so the filter pills can show how many accounts sit in
   * each role without a second round-trip.
   */
  async findAll(limit = 50, offset = 0, filters?: AdminUserFilters) {
    const term = filters?.search?.trim()
    const role = filters?.role

    const scoped = this.prisma.orm.public.User.with((users) => {
      if (!term && !role) return undefined
      return users.where((user) => {
        const conditions = []
        if (term) {
          conditions.push(
            or(
              user.email.ilike(`%${term}%`),
              user.name.ilike(`%${term}%`),
              user.firstName.ilike(`%${term}%`),
              user.lastName.ilike(`%${term}%`),
            ),
          )
        }
        if (role) {
          conditions.push(
            role === "PATIENT"
              ? or(user.role.eq(role), user.role.isNull())
              : user.role.eq(role),
          )
        }
        return and(...conditions)
      })
    })

    const [items, totalResult, roleGroups] = await Promise.all([
      scoped
        .select(
          "id",
          "name",
          "firstName",
          "middleName",
          "lastName",
          "email",
          "emailVerified",
          "mobile",
          "mobileVerified",
          "preferredLang",
          "image",
          "role",
          "banned",
          "banReason",
          "banExpires",
          "createdAt",
          "updatedAt",
        )
        .orderBy((user) => user.createdAt.desc())
        .limit(limit)
        .offset(offset)
        .all(),
      scoped.aggregate((a) => ({ count: a.count() })),
      // Role counts ignore the selected role while honoring the search term.
      this.prisma.orm.public.User.with((users) => {
        if (!term) return undefined
        return users.where((user) =>
          or(
            user.email.ilike(`%${term}%`),
            user.name.ilike(`%${term}%`),
            user.firstName.ilike(`%${term}%`),
            user.lastName.ilike(`%${term}%`),
          ),
        )
      })
        .groupBy("role")
        .aggregate((a) => ({ count: a.count() })),
    ])

    const roleCounts: Record<Role, number> = {
      PATIENT: 0,
      DOCTOR: 0,
      ADMIN: 0,
    }
    for (const group of roleGroups) {
      roleCounts[group.role ?? "PATIENT"] += group.count
    }

    return {
      items: items.map((item) => ({
        ...item,
        role: item.role ?? "PATIENT",
      })),
      total: totalResult.count,
      limit,
      offset,
      roleCounts,
    }
  }

  /**
   * Fetch a single user by ID.
   * Throws 404 if not found.
   */
  async findById(id: string) {
    const user = await this.prisma.orm.public.User.where({ id })
      .select(
        "id",
        "name",
        "firstName",
        "middleName",
        "lastName",
        "email",
        "emailVerified",
        "mobile",
        "mobileVerified",
        "preferredLang",
        "image",
        "role",
        "banned",
        "banReason",
        "banExpires",
        "createdAt",
        "updatedAt",
      )
      .first()

    if (!user) {
      throw new NotFoundException(`User with id "${id}" not found`)
    }

    return user
  }

  /**
   * Update display name or image for a user.
   * Only the owner or an admin can update.
   */
  async updateProfile(
    id: string,
    requesterId: string,
    requesterRole: Role,
    data: {
      firstName?: string
      middleName?: string
      lastName?: string
      /** Direct display-name edit (admin path). Overrides the computed name. */
      name?: string
      image?: string
      role?: Role
    },
  ) {
    if (requesterId !== id && requesterRole !== "ADMIN") {
      throw new ForbiddenException("You can only update your own profile")
    }

    if (data.role !== undefined) {
      throw new ForbiddenException("Use the dedicated role-management flow")
    }

    await this.findById(id) // ensure exists

    // Auto-compute name from individual parts
    const hasNameUpdate =
      data.firstName !== undefined ||
      data.middleName !== undefined ||
      data.lastName !== undefined
    const name = hasNameUpdate
      ? [
          data.firstName ?? undefined,
          data.middleName ?? undefined,
          data.lastName ?? undefined,
        ]
          .filter((n): n is string => !!n)
          .join(" ")
      : data.name?.trim() || undefined

    const updated = await this.prisma.orm.public.User.where({ id })
      .select("id", "name", "email", "image", "role", "updatedAt")
      .updateFirst({
        ...(data.firstName !== undefined ? { firstName: data.firstName } : {}),
        ...(data.middleName !== undefined
          ? { middleName: data.middleName }
          : {}),
        ...(data.lastName !== undefined ? { lastName: data.lastName } : {}),
        ...(name !== undefined ? { name } : {}),
        ...(data.image !== undefined ? { image: data.image } : {}),
      })
    if (!updated) {
      throw new NotFoundException(`User with id "${id}" not found`)
    }

    await this.auditLogs.createLog(requesterId, "Updated profile", id)

    // Trigger security alerts
    if (data.image) {
      await this.alertsService.createAlert(
        id,
        "Profile Picture Updated",
        "Your account avatar image was successfully updated.",
      )
    }
    if (hasNameUpdate) {
      await this.alertsService.createAlert(
        id,
        "Profile Info Updated",
        "Your account name was successfully updated.",
      )
    }

    return updated
  }

  /**
   * Ban a user (admin only).
   */
  async banUser(
    actorId: string,
    id: string,
    data: { reason?: string; expiresAt?: Date },
  ) {
    if (actorId === id) {
      throw new ForbiddenException("Cannot ban your own account")
    }
    await this.findById(id) // ensure exists

    // Revoke all active sessions and ban user atomically
    const updated = await this.prisma.transaction(async (tx) => {
      await tx.orm.public.Session.where({ userId: id }).deleteAll()

      const banned = await tx.orm.public.User.where({ id })
        .select("id", "email", "banned", "banReason", "banExpires")
        .updateFirst({
          banned: true,
          banReason: data.reason ?? null,
          banExpires: data.expiresAt ?? null,
        })
      if (!banned) {
        throw new NotFoundException(`User with id "${id}" not found`)
      }
      return banned
    })

    // Kill live socket connections: a revoked session must not keep
    // receiving notifications/events until the client happens to reconnect.
    this.socket.disconnectUser(id)

    await this.auditLogs.createLog(
      actorId,
      "Banned user",
      id,
      data.reason ?? undefined,
    )

    return updated
  }

  /**
   * Unban a user (admin only).
   */
  async unbanUser(actorId: string, id: string) {
    await this.findById(id)

    const updated = await this.prisma.orm.public.User.where({ id })
      .select("id", "email", "banned")
      .updateFirst({ banned: false, banReason: null, banExpires: null })
    if (!updated) {
      throw new NotFoundException(`User with id "${id}" not found`)
    }

    await this.auditLogs.createLog(actorId, "Unbanned user", id)

    return updated
  }

  /**
   * Promote or demote a user's role (admin only).
   */
  async setRole(actorId: string, id: string, role: Role) {
    if (actorId === id) {
      throw new ForbiddenException("Cannot change your own role")
    }
    await this.findById(id)

    const updated = await this.prisma.orm.public.User.where({ id })
      .select("id", "email", "role")
      .updateFirst({ role })
    if (!updated) {
      throw new NotFoundException(`User with id "${id}" not found`)
    }

    await this.auditLogs.createLog(actorId, `Changed role to ${role}`, id)

    return { ...updated, role: updated.role ?? role }
  }

  /**
   * Fetch all active sessions for a user, sorted by creation date.
   */
  async getActiveSessions(userId: string, currentSessionId: string) {
    const sessions = await this.prisma.orm.public.Session.where({ userId })
      .orderBy((session) => session.createdAt.desc())
      .all()

    return sessions.map((s) => ({
      id: s.id,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      isCurrent: s.id === currentSessionId,
    }))
  }

  /**
   * Revoke a specific active session.
   * Verify session ownership.
   */
  async revokeSession(userId: string, sessionId: string) {
    const session = await this.prisma.orm.public.Session.where({
      id: sessionId,
      userId,
    }).first()

    if (!session) {
      throw new NotFoundException(`Session with id "${sessionId}" not found`)
    }

    await this.prisma.orm.public.Session.where({
      id: sessionId,
    }).deleteFirst()

    await this.auditLogs.createLog(
      userId,
      "Revoked active session",
      userId,
      `Session ID: ${sessionId}`,
    )

    // Trigger security alert
    await this.alertsService.createAlert(
      userId,
      "Device Session Revoked",
      `An active device session (ID: ${sessionId}) was successfully revoked.`,
    )

    return { success: true }
  }

  /**
   * Revoke all other sessions except the current active one.
   */
  async revokeOtherSessions(userId: string, currentSessionId: string) {
    await this.prisma.orm.public.Session.where((session) =>
      and(session.userId.eq(userId), session.id.neq(currentSessionId)),
    ).deleteAll()

    await this.auditLogs.createLog(
      userId,
      "Revoked other active sessions",
      userId,
    )

    // Trigger security alert
    await this.alertsService.createAlert(
      userId,
      "Multiple Device Sessions Revoked",
      "All other active device sessions were successfully terminated.",
    )

    return { success: true }
  }

  /**
   * Deactivate and anonymize the account while retaining clinical records.
   * Healthcare records and appointment history must not be deleted merely
   * because authentication access is withdrawn. Direct identifiers and
   * authentication artifacts are removed in the same transaction so the
   * account can never be left half-anonymized.
   */
  async deleteAccount(userId: string) {
    const account = await this.prisma.orm.public.User.where({ id: userId })
      .select("email")
      .include("doctorProfile", (profile) => profile.select("id"))
      .first()
    if (!account) {
      throw new NotFoundException(`User with id "${userId}" not found`)
    }

    const avatarKeys = await this.storage.listFiles(`avatar-${userId}-`)

    // Fail closed if object cleanup fails; the user can retry the request.
    await Promise.all(avatarKeys.map((key) => this.storage.deleteFile(key)))

    const anonymizedEmail = `deleted-${userId}@invalid.telehealth`

    await this.prisma.transaction(async (tx) => {
      // Keep the row so appointment and clinical-record foreign keys remain
      // valid, but remove direct identifiers and all authentication access.
      await tx.orm.public.User.where({ id: userId }).updateFirst({
        email: anonymizedEmail,
        emailVerified: false,
        mobile: null,
        mobileVerified: false,
        name: null,
        firstName: null,
        middleName: null,
        lastName: null,
        image: null,
        banned: true,
        banReason: "Account deleted by user",
        banExpires: null,
        failedLoginAttempts: 0,
        lockoutUntil: null,
        privacyPolicyAcceptedAt: null,
        privacyPolicyVersion: null,
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorBackupCodes: null,
      })

      // Patient contact details and government identifiers are direct PII.
      // Clinical attributes (DOB, measurements, and medical history) remain
      // available for continuity of care.
      await tx.orm.public.PatientProfile.where({ userId }).updateAll({
        phone: null,
        address: null,
        philhealthNumber: null,
      })

      // A doctor account may also be deleted. Keep the professional profile
      // for appointment/record foreign keys, but hide it and remove license,
      // accreditation, clinic, and biography identifiers.
      await tx.orm.public.DoctorProfile.where({ userId }).updateAll({
        prcLicenseNumber: `deleted-${userId}`,
        philhealthAccreditation: null,
        pdeaS2License: null,
        pdeaS2Expiry: null,
        bio: null,
        clinicAddress: null,
        isApproved: false,
        isVerified: false,
        verifiedAt: null,
        rejectionReason: null,
      })

      await tx.orm.public.Session.where({ userId }).deleteAll()
      await tx.orm.public.Account.where({ userId }).deleteAll()
      await tx.orm.public.twoFactor.where({ userId }).deleteAll()
      await tx.orm.public.NotificationPreference.where({ userId }).deleteAll()
      await tx.orm.public.PushSubscription.where({ userId }).deleteAll()
      await tx.orm.public.Notification.where({ userId }).deleteAll()
      await tx.orm.public.SecurityAlert.where({ userId }).deleteAll()

      // Pending verification records have no foreign key to User and may
      // contain the original email address, so remove them explicitly.
      await tx.orm.public.Verification.where((verification) =>
        or(
          verification.identifier.eq(account.email),
          verification.identifier.eq(userId),
        ),
      ).deleteAll()

      // Consent history is retained for compliance, but request IP addresses
      // are direct account data and must not survive deactivation.
      await tx.orm.public.ConsentLog.where({ userId }).updateAll({
        ipAddress: null,
      })

      // Conversations are retained as clinical context, but message bodies may
      // contain identifiers that were not present in the structured profile.
      await tx.orm.public.ChatMessage.where((message) =>
        or(message.senderId.eq(userId), message.receiverId.eq(userId)),
      ).updateAll({ content: "[Message removed with deleted account]" })

      // Medical-document bytes are retained for care/legal obligations. Their
      // original filenames can contain patient identifiers, so redact those.
      await tx.orm.public.MedicalDocument.where((document) =>
        or(document.patientId.eq(userId), document.uploadedById.eq(userId)),
      ).updateAll({ fileName: "redacted-document" })

      // Reviews are user-authored public content rather than clinical records.
      // Remove a deleted patient's reviews instead of exposing a pseudonymous
      // account that still represents that person.
      await tx.orm.public.Review.where({ patientId: userId }).deleteAll()

      // Audit trails are retained, but email addresses are replaced with the
      // same stable pseudonym used by the deactivated account.
      await tx.orm.public.AuditLog.where({ actorId: userId }).updateAll({
        actorEmail: anonymizedEmail,
        reason: null,
      })
      await tx.orm.public.AuditLog.where((log) =>
        log.targetId.in([
          userId,
          ...(account.doctorProfile ? [account.doctorProfile.id] : []),
        ]),
      ).updateAll({ targetEmail: anonymizedEmail })
      await tx.orm.public.AuditLog.create({
        action: "Anonymized own account",
        actorId: userId,
        actorEmail: anonymizedEmail,
        targetId: userId,
        targetEmail: anonymizedEmail,
      })
    })

    // A revoked session must not keep receiving live events while the client
    // waits for its next session check.
    this.socket.disconnectUser(userId)

    return { success: true }
  }
}
