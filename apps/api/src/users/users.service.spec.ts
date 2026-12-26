import { ForbiddenException, NotFoundException } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryContext,
  queryLimit,
  queryOffset,
  queryWhere,
} from "@test/mocks/prisma8"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { SocketService } from "../notifications/socket.service"
import { PrismaService } from "../prisma/prisma.service"
import { SecurityAlertsService } from "../security-alerts/security-alerts.service"
import { StorageService } from "../storage/storage.service"
import { UsersService } from "./users.service"

type MockAuditLogs = {
  createLog: jest.Mock
}

type MockAlerts = {
  createAlert: jest.Mock
}

describe("UsersService", () => {
  let service: UsersService
  let prisma: Prisma8Mock
  let auditLogs: MockAuditLogs
  let alerts: MockAlerts
  let storage: { deleteFile: jest.Mock; listFiles: jest.Mock }
  let socket: { disconnectUser: jest.Mock }

  beforeEach(async () => {
    const prismaMock = createPrisma8Mock()
    prisma = prismaMock
    const auditMock: MockAuditLogs = { createLog: jest.fn() }
    const alertsMock: MockAlerts = { createAlert: jest.fn() }
    socket = { disconnectUser: jest.fn() }
    const storageMock = { deleteFile: jest.fn(), listFiles: jest.fn() }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: PrismaService,
          useValue: prismaMock as unknown as PrismaService,
        },
        {
          provide: AuditLogsService,
          useValue: auditMock as unknown as AuditLogsService,
        },
        {
          provide: SecurityAlertsService,
          useValue: alertsMock as unknown as SecurityAlertsService,
        },
        {
          provide: SocketService,
          useValue: socket as unknown as SocketService,
        },
        {
          provide: StorageService,
          useValue: storageMock as unknown as StorageService,
        },
      ],
    }).compile()

    service = module.get<UsersService>(UsersService)
    auditLogs = module.get<AuditLogsService>(
      AuditLogsService,
    ) as unknown as MockAuditLogs
    alerts = module.get<SecurityAlertsService>(
      SecurityAlertsService,
    ) as unknown as MockAlerts
    storage = module.get<StorageService>(StorageService) as unknown as {
      deleteFile: jest.Mock
      listFiles: jest.Mock
    }
  })

  it("findById should throw when user is missing", async () => {
    prisma.orm.public.User.first.mockResolvedValue(null)

    await expect(service.findById("missing")).rejects.toThrow(NotFoundException)
  })

  it("updateProfile should reject non-owner non-admin", async () => {
    await expect(
      service.updateProfile("target", "requester", "PATIENT", {
        firstName: "X",
      }),
    ).rejects.toThrow(ForbiddenException)
  })

  it("updateProfile should update and emit audit/security alerts", async () => {
    prisma.orm.public.User.first.mockResolvedValueOnce({
      id: "u1",
      email: "u@x.com",
    })
    prisma.orm.public.User.updateFirst.mockResolvedValue({
      id: "u1",
      name: "New",
      role: "PATIENT",
    })

    const result = await service.updateProfile("u1", "u1", "PATIENT", {
      firstName: "New",
      image: "https://img",
    })

    expect(result).toEqual(expect.objectContaining({ id: "u1" }))
    expect(auditLogs.createLog).toHaveBeenCalledWith(
      "u1",
      "Updated profile",
      "u1",
    )
    expect(alerts.createAlert).toHaveBeenCalledTimes(2)
  })

  it("getActiveSessions should map sessions and mark current", async () => {
    prisma.orm.public.Session.all.mockResolvedValue([
      {
        id: "s1",
        ipAddress: "127.0.0.1",
        userAgent: "Chrome",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        expiresAt: new Date("2026-01-02T00:00:00.000Z"),
      },
    ])

    const result = await service.getActiveSessions("u1", "s1")

    expect(result).toEqual([
      expect.objectContaining({
        id: "s1",
        isCurrent: true,
        createdAt: "2026-01-01T00:00:00.000Z",
        expiresAt: "2026-01-02T00:00:00.000Z",
      }),
    ])
  })

  it("revokeSession should throw when session is not found", async () => {
    prisma.orm.public.Session.first.mockResolvedValue(null)

    await expect(service.revokeSession("u1", "missing")).rejects.toThrow(
      NotFoundException,
    )
  })

  it("revokeSession should delete session and log alert", async () => {
    prisma.orm.public.Session.first.mockResolvedValue({
      id: "s1",
      userId: "u1",
    })
    prisma.orm.public.Session.deleteFirst.mockResolvedValue({ id: "s1" })

    await expect(service.revokeSession("u1", "s1")).resolves.toEqual({
      success: true,
    })

    expect(queryWhere(prisma.orm.public.Session.deleteFirst)).toEqual({
      id: "s1",
    })
    expect(auditLogs.createLog).toHaveBeenCalledWith(
      "u1",
      "Revoked active session",
      "u1",
      "Session ID: s1",
    )
    expect(alerts.createAlert).toHaveBeenCalledWith(
      "u1",
      "Device Session Revoked",
      "An active device session (ID: s1) was successfully revoked.",
    )
  })

  it("revokeOtherSessions should delete others and log", async () => {
    prisma.orm.public.Session.deleteAll.mockResolvedValue([
      { id: "s2" },
      { id: "s3" },
    ])

    await expect(service.revokeOtherSessions("u1", "current")).resolves.toEqual(
      {
        success: true,
      },
    )

    expect(queryWhere(prisma.orm.public.Session.deleteAll)).toEqual({
      AND: [{ userId: "u1" }, { id: { neq: "current" } }],
    })
    expect(auditLogs.createLog).toHaveBeenCalledWith(
      "u1",
      "Revoked other active sessions",
      "u1",
    )
  })

  it("deleteAccount should anonymize direct identifiers and revoke account access", async () => {
    prisma.orm.public.User.first.mockResolvedValue({
      email: "u1@x.com",
      doctorProfile: null,
    })
    storage.listFiles.mockResolvedValue([
      "avatar-u1-100.jpg",
      "avatar-u1-123.png",
    ])

    const result = await service.deleteAccount("u1")

    expect(storage.listFiles).toHaveBeenCalledWith("avatar-u1-")
    expect(storage.deleteFile).toHaveBeenCalledTimes(2)
    expect(storage.deleteFile).toHaveBeenCalledWith("avatar-u1-100.jpg")
    expect(storage.deleteFile).toHaveBeenCalledWith("avatar-u1-123.png")
    expect(prisma.transaction).toHaveBeenCalledTimes(1)
    expect(queryWhere(prisma.orm.public.User.updateFirst)).toEqual({
      id: "u1",
    })
    expect(prisma.orm.public.User.updateFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "deleted-u1@invalid.telehealth",
        emailVerified: false,
        mobile: null,
        image: null,
        banned: true,
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorBackupCodes: null,
      }),
    )
    expect(queryWhere(prisma.orm.public.PatientProfile.updateAll)).toEqual({
      userId: "u1",
    })
    expect(prisma.orm.public.PatientProfile.updateAll).toHaveBeenCalledWith({
      phone: null,
      address: null,
      philhealthNumber: null,
    })
    expect(queryWhere(prisma.orm.public.Session.deleteAll)).toEqual({
      userId: "u1",
    })
    expect(queryWhere(prisma.orm.public.Account.deleteAll)).toEqual({
      userId: "u1",
    })
    expect(queryWhere(prisma.orm.public.twoFactor.deleteAll)).toEqual({
      userId: "u1",
    })
    expect(queryWhere(prisma.orm.public.Notification.deleteAll)).toEqual({
      userId: "u1",
    })
    expect(queryWhere(prisma.orm.public.PushSubscription.deleteAll)).toEqual({
      userId: "u1",
    })
    expect(queryWhere(prisma.orm.public.Verification.deleteAll)).toEqual({
      OR: [{ identifier: "u1@x.com" }, { identifier: "u1" }],
    })
    expect(queryWhere(prisma.orm.public.ConsentLog.updateAll)).toEqual({
      userId: "u1",
    })
    expect(prisma.orm.public.ConsentLog.updateAll).toHaveBeenCalledWith({
      ipAddress: null,
    })
    expect(queryWhere(prisma.orm.public.ChatMessage.updateAll)).toEqual({
      OR: [{ senderId: "u1" }, { receiverId: "u1" }],
    })
    expect(prisma.orm.public.ChatMessage.updateAll).toHaveBeenCalledWith({
      content: "[Message removed with deleted account]",
    })
    expect(queryWhere(prisma.orm.public.MedicalDocument.updateAll)).toEqual({
      OR: [{ patientId: "u1" }, { uploadedById: "u1" }],
    })
    expect(prisma.orm.public.MedicalDocument.updateAll).toHaveBeenCalledWith({
      fileName: "redacted-document",
    })
    expect(queryWhere(prisma.orm.public.Review.deleteAll)).toEqual({
      patientId: "u1",
    })
    expect(prisma.orm.public.AuditLog.create).toHaveBeenCalledWith({
      action: "Anonymized own account",
      actorId: "u1",
      actorEmail: "deleted-u1@invalid.telehealth",
      targetId: "u1",
      targetEmail: "deleted-u1@invalid.telehealth",
    })
    expect(auditLogs.createLog).not.toHaveBeenCalled()
    expect(socket.disconnectUser).toHaveBeenCalledWith("u1")
    expect(result).toEqual({ success: true })
  })

  it("deleteAccount should hide a doctor profile and scrub its credentials", async () => {
    prisma.orm.public.User.first.mockResolvedValue({
      email: "doctor@x.com",
      doctorProfile: { id: "doctor-1" },
    })
    storage.listFiles.mockResolvedValue([])

    await service.deleteAccount("doctor-user")

    expect(queryWhere(prisma.orm.public.DoctorProfile.updateAll)).toEqual({
      userId: "doctor-user",
    })
    expect(prisma.orm.public.DoctorProfile.updateAll).toHaveBeenCalledWith(
      expect.objectContaining({
        prcLicenseNumber: "deleted-doctor-user",
        philhealthAccreditation: null,
        pdeaS2License: null,
        bio: null,
        clinicAddress: null,
        isApproved: false,
        isVerified: false,
      }),
    )
    expect(queryWhere(prisma.orm.public.AuditLog.updateAll)).toEqual({
      targetId: { in: ["doctor-user", "doctor-1"] },
    })
    expect(prisma.orm.public.AuditLog.updateAll).toHaveBeenCalledWith({
      targetEmail: "deleted-doctor-user@invalid.telehealth",
    })
  })

  it("deleteAccount should keep the account when storage cleanup fails", async () => {
    prisma.orm.public.User.first.mockResolvedValue({
      email: "u1@x.com",
      doctorProfile: null,
    })
    storage.listFiles.mockResolvedValue(["avatar-u1-100.jpg"])
    storage.deleteFile.mockRejectedValue(new Error("S3 unavailable"))

    await expect(service.deleteAccount("u1")).rejects.toThrow("S3 unavailable")
    expect(prisma.transaction).not.toHaveBeenCalled()
    expect(prisma.orm.public.User.updateFirst).not.toHaveBeenCalled()
    expect(prisma.orm.public.AuditLog.create).not.toHaveBeenCalled()
  })

  describe("findAll", () => {
    const mockAggregateResults = (
      total = 0,
      roleGroups: Array<{ role: string; count: number }> = [],
    ) => {
      prisma.orm.public.User.aggregate
        .mockResolvedValueOnce({ count: total })
        .mockResolvedValueOnce(roleGroups)
    }

    beforeEach(() => {
      prisma.orm.public.User.all.mockResolvedValue([])
    })

    it("should filter by a case-insensitive search term", async () => {
      mockAggregateResults()

      await service.findAll(25, 0, { search: "alice" })

      expect(queryWhere(prisma.orm.public.User.all)).toEqual({
        AND: [
          {
            OR: [
              { email: { ilike: "%alice%" } },
              { name: { ilike: "%alice%" } },
              { firstName: { ilike: "%alice%" } },
              { lastName: { ilike: "%alice%" } },
            ],
          },
        ],
      })
      expect(queryLimit(prisma.orm.public.User.all)).toBe(25)
      expect(queryOffset(prisma.orm.public.User.all)).toBe(0)
    })

    it("should restrict the result to a single role", async () => {
      mockAggregateResults()

      await service.findAll(50, 0, { role: "DOCTOR" })

      expect(queryWhere(prisma.orm.public.User.all)).toEqual({
        AND: [{ role: "DOCTOR" }],
      })
    })

    it("should combine the search term and the role filter", async () => {
      mockAggregateResults()

      await service.findAll(50, 0, { search: "alice", role: "PATIENT" })

      expect(queryWhere(prisma.orm.public.User.all)).toEqual({
        AND: [
          {
            OR: [
              { email: { ilike: "%alice%" } },
              { name: { ilike: "%alice%" } },
              { firstName: { ilike: "%alice%" } },
              { lastName: { ilike: "%alice%" } },
            ],
          },
          { OR: [{ role: "PATIENT" }, { role: { isNull: true } }] },
        ],
      })
    })

    it("should ignore a blank search term", async () => {
      mockAggregateResults()

      await service.findAll(50, 0, { search: "   " })

      expect(queryWhere(prisma.orm.public.User.all)).toEqual({})
    })

    it("should return role counts that ignore the selected role", async () => {
      mockAggregateResults(2, [
        { role: "PATIENT", count: 5 },
        { role: null, count: 1 },
        { role: "DOCTOR", count: 3 },
        { role: "ADMIN", count: 1 },
      ])

      const result = await service.findAll(50, 0, { role: "PATIENT" })

      expect(result.roleCounts).toEqual({
        PATIENT: 6,
        DOCTOR: 3,
        ADMIN: 1,
      })
      // The facet must ignore the selected role so the pills stay stable.
      expect(queryWhere(prisma.orm.public.User.aggregate, 1)).toEqual({})
      expect(queryContext(prisma.orm.public.User.aggregate, 1).groupBy).toEqual(
        [["role"]],
      )
    })
  })
})
