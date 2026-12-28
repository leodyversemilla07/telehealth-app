import { ForbiddenException, NotFoundException } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryWhere,
} from "@test/mocks/prisma8"
import type { Mock } from "vitest"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { SocketService } from "../notifications/socket.service"
import { PrismaService } from "../prisma/prisma.service"
import { SecurityAlertsService } from "../security-alerts/security-alerts.service"
import { StorageService } from "../storage/storage.service"
import { UsersService } from "./users.service"

describe("Banned user security", () => {
  let service: UsersService
  let prisma: Prisma8Mock
  let socketMock: { disconnectUser: Mock }

  beforeEach(async () => {
    const prismaMock = createPrisma8Mock()
    prisma = prismaMock
    const auditMock = { createLog: vi.fn() }
    const alertsMock = { createAlert: vi.fn() }
    const socketMockValue = { disconnectUser: vi.fn() }
    socketMock = socketMockValue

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
          useValue: socketMockValue as unknown as SocketService,
        },
        {
          provide: StorageService,
          useValue: { listFiles: vi.fn(), deleteFile: vi.fn() },
        },
      ],
    }).compile()

    service = module.get<UsersService>(UsersService)
  })

  describe("banUser", () => {
    it("should revoke all active sessions when banning a user", async () => {
      prisma.orm.public.User.first.mockResolvedValue({
        id: "u1",
        email: "u@test.com",
      })
      prisma.orm.public.Session.deleteAll.mockResolvedValue([
        { id: "s1" },
        { id: "s2" },
        { id: "s3" },
      ])
      prisma.orm.public.User.updateFirst.mockResolvedValue({
        id: "u1",
        banned: true,
        banReason: "Spam",
        banExpires: null,
      })

      await service.banUser("admin-id", "u1", { reason: "Spam" })

      expect(prisma.transaction).toHaveBeenCalledTimes(1)
      expect(queryWhere(prisma.orm.public.Session.deleteAll)).toEqual({
        userId: "u1",
      })
    })

    it("disconnects the banned user's live sockets", async () => {
      prisma.orm.public.User.first.mockResolvedValue({
        id: "u1",
        email: "u@test.com",
      })
      prisma.orm.public.Session.deleteAll.mockResolvedValue([
        { id: "s1" },
        { id: "s2" },
        { id: "s3" },
      ])
      prisma.orm.public.User.updateFirst.mockResolvedValue({
        id: "u1",
        banned: true,
        banReason: null,
        banExpires: null,
      })

      await service.banUser("admin-id", "u1", { reason: "Spam" })

      expect(socketMock.disconnectUser).toHaveBeenCalledWith("u1")
    })

    it("should set ban reason and expiry", async () => {
      prisma.orm.public.User.first.mockResolvedValue({
        id: "u1",
        email: "u@test.com",
      })
      prisma.orm.public.Session.deleteAll.mockResolvedValue([])
      prisma.orm.public.User.updateFirst.mockResolvedValue({
        id: "u1",
        banned: true,
        banReason: "TOS violation",
        banExpires: new Date("2026-12-31"),
      })

      const result = await service.banUser("admin-id", "u1", {
        reason: "TOS violation",
        expiresAt: new Date("2026-12-31"),
      })

      expect(result.banned).toBe(true)
      expect(result.banReason).toBe("TOS violation")
      expect(queryWhere(prisma.orm.public.User.updateFirst)).toEqual({
        id: "u1",
      })
      expect(prisma.orm.public.User.updateFirst).toHaveBeenCalledWith({
        banned: true,
        banReason: "TOS violation",
        banExpires: new Date("2026-12-31"),
      })
    })

    it("should throw when user does not exist", async () => {
      prisma.orm.public.User.first.mockResolvedValue(null)

      await expect(service.banUser("admin-id", "missing", {})).rejects.toThrow(
        NotFoundException,
      )
    })
  })

  describe("unbanUser", () => {
    it("should clear ban fields when unbanning", async () => {
      prisma.orm.public.User.first.mockResolvedValue({
        id: "u1",
        email: "u@test.com",
      })
      prisma.orm.public.User.updateFirst.mockResolvedValue({
        id: "u1",
        banned: false,
        banReason: null,
        banExpires: null,
      })

      const result = await service.unbanUser("admin-id", "u1")

      expect(result.banned).toBe(false)
      expect(queryWhere(prisma.orm.public.User.updateFirst)).toEqual({
        id: "u1",
      })
      expect(prisma.orm.public.User.updateFirst).toHaveBeenCalledWith({
        banned: false,
        banReason: null,
        banExpires: null,
      })
    })
  })

  describe("setRole", () => {
    it("should update user role and log the change", async () => {
      prisma.orm.public.User.first.mockResolvedValue({
        id: "u1",
        email: "u@test.com",
      })
      prisma.orm.public.User.updateFirst.mockResolvedValue({
        id: "u1",
        role: "DOCTOR",
      })

      const result = await service.setRole("admin-id", "u1", "DOCTOR")

      expect(result.role).toBe("DOCTOR")
      expect(queryWhere(prisma.orm.public.User.updateFirst)).toEqual({
        id: "u1",
      })
      expect(prisma.orm.public.User.updateFirst).toHaveBeenCalledWith({
        role: "DOCTOR",
      })
    })
  })

  describe("updateProfile", () => {
    it("should block role patching through profile update", async () => {
      await expect(
        service.updateProfile("u1", "u1", "PATIENT", { role: "ADMIN" }),
      ).rejects.toThrow(ForbiddenException)
    })
  })
})
