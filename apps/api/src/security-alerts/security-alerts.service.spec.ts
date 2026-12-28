import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryOrderBy,
  queryWhere,
} from "@test/mocks/prisma8"
import type { Mock } from "vitest"
import { EmailService } from "../common/services/email.service"
import { PrismaService } from "../prisma/prisma.service"
import { SecurityAlertsService } from "./security-alerts.service"

type MockEmailService = {
  sendSecurityAlert: Mock
}

describe("SecurityAlertsService", () => {
  let service: SecurityAlertsService
  let prisma: Prisma8Mock
  let emailService: MockEmailService

  beforeEach(async () => {
    prisma = createPrisma8Mock()
    const emailMock: MockEmailService = { sendSecurityAlert: vi.fn() }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SecurityAlertsService,
        {
          provide: PrismaService,
          useValue: prisma as unknown as PrismaService,
        },
        {
          provide: EmailService,
          useValue: emailMock as unknown as EmailService,
        },
      ],
    }).compile()

    service = module.get<SecurityAlertsService>(SecurityAlertsService)
    emailService = module.get<EmailService>(
      EmailService,
    ) as unknown as MockEmailService
  })

  describe("createAlert", () => {
    it("should silently return when user is not found", async () => {
      prisma.orm.public.User.first.mockResolvedValue(null)

      const result = await service.createAlert("missing", "Test", "Message")

      expect(result).toBeUndefined()
      expect(prisma.orm.public.SecurityAlert.create).not.toHaveBeenCalled()
      expect(emailService.sendSecurityAlert).not.toHaveBeenCalled()
    })

    it("should create alert and send email when user exists", async () => {
      prisma.orm.public.User.first.mockResolvedValue({
        id: "u1",
        email: "user@test.com",
      })
      prisma.orm.public.SecurityAlert.create.mockResolvedValue({
        id: "alert-1",
        userId: "u1",
        title: "Test Alert",
        message: "Test message",
        createdAt: new Date(),
      })

      const result = await service.createAlert(
        "u1",
        "Test Alert",
        "Test message",
        "192.168.1.1",
        "Chrome",
      )

      expect(result).toEqual(expect.objectContaining({ id: "alert-1" }))
      expect(queryWhere(prisma.orm.public.User.first)).toEqual({ id: "u1" })
      expect(prisma.orm.public.SecurityAlert.create).toHaveBeenCalledWith({
        userId: "u1",
        title: "Test Alert",
        message: "Test message",
        ipAddress: "192.168.1.1",
        userAgent: "Chrome",
      })
      expect(emailService.sendSecurityAlert).toHaveBeenCalledWith(
        "user@test.com",
        "Test Alert",
        "Test message",
      )
    })

    it("should handle null ipAddress and userAgent", async () => {
      prisma.orm.public.User.first.mockResolvedValue({
        id: "u1",
        email: "user@test.com",
      })
      prisma.orm.public.SecurityAlert.create.mockResolvedValue({
        id: "alert-2",
      })

      await service.createAlert("u1", "Title", "Message", null, null)

      expect(prisma.orm.public.SecurityAlert.create).toHaveBeenCalledWith({
        userId: "u1",
        title: "Title",
        message: "Message",
        ipAddress: null,
        userAgent: null,
      })
    })
  })

  describe("getAlerts", () => {
    it("should return alerts sorted by newest first", async () => {
      const alerts = [
        { id: "a1", createdAt: new Date("2026-06-02") },
        { id: "a2", createdAt: new Date("2026-06-01") },
      ]
      prisma.orm.public.SecurityAlert.all.mockResolvedValue(alerts)

      const result = await service.getAlerts("u1")

      expect(result).toEqual(alerts)
      expect(queryWhere(prisma.orm.public.SecurityAlert.all)).toEqual({
        userId: "u1",
      })
      expect(queryOrderBy(prisma.orm.public.SecurityAlert.all)).toEqual({
        createdAt: "desc",
      })
    })
  })

  describe("markAsRead", () => {
    it("should mark all unread alerts as read", async () => {
      prisma.orm.public.SecurityAlert.updateAll.mockResolvedValue([
        { id: "a1", read: true },
      ])

      const result = await service.markAsRead("u1")

      expect(result).toEqual({ success: true })
      expect(queryWhere(prisma.orm.public.SecurityAlert.updateAll)).toEqual({
        userId: "u1",
        read: false,
      })
      expect(prisma.orm.public.SecurityAlert.updateAll).toHaveBeenCalledWith({
        read: true,
      })
    })
  })
})
