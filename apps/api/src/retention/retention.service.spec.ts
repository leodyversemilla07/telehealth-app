import { ConfigService } from "@nestjs/config"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryWhere,
  whereArgs,
} from "@test/mocks/prisma8"
import type { Mock } from "vitest"
import { PrismaService } from "../prisma/prisma.service"
import { RedisService } from "../redis/redis.service"
import { RetentionService } from "./retention.service"

/**
 * Evaluate the raw `where` callbacks for one field. `queryWhere` normalizes
 * `Date` values to `{}`, so this helper preserves the exact instant values.
 */
function evaluateFieldWhereCallbacks(
  terminalMock: Mock,
  field: string,
): unknown[] {
  const fieldProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop !== field) return undefined
        return new Proxy(
          {},
          {
            get(_opTarget, op) {
              if (typeof op !== "string") return undefined
              return (value: unknown) => ({ [field]: { [op]: value } })
            },
          },
        )
      },
    },
  )

  return (whereArgs(terminalMock) as unknown[])
    .filter(
      (predicate): predicate is (record: unknown) => unknown =>
        typeof predicate === "function",
    )
    .map((predicate) => predicate(fieldProxy))
}

function buildConfigMock(overrides: Record<string, number> = {}): {
  get: Mock
} {
  return {
    get: vi.fn((key: string) => overrides[key] ?? undefined),
  }
}

describe("RetentionService", () => {
  let service: RetentionService
  let prisma: Prisma8Mock
  let config: { get: Mock }

  beforeEach(async () => {
    prisma = createPrisma8Mock()
    config = buildConfigMock()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RetentionService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: config },
        {
          provide: RedisService,
          useValue: {
            tryAcquireLock: vi.fn().mockResolvedValue("lock-token"),
            releaseLock: vi.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile()

    service = module.get<RetentionService>(RetentionService)
  })

  describe("purgeOldRecords", () => {
    it("should run every purge step and return early on no-op results", async () => {
      prisma.orm.public.Verification.deleteAndCount.mockResolvedValue(3)
      prisma.orm.public.Notification.deleteAndCount.mockResolvedValue(2)
      prisma.orm.public.SecurityAlert.deleteAndCount.mockResolvedValue(1)
      prisma.orm.public.AuditLog.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.DoctorProfile.all.mockResolvedValue([])

      await service.purgeOldRecords()

      expect(prisma.orm.public.Verification.deleteAndCount).toHaveBeenCalled()
      expect(
        evaluateFieldWhereCallbacks(
          prisma.orm.public.Verification.deleteAndCount,
          "createdAt",
        ),
      ).toEqual([{ createdAt: { lt: expect.any(Date) } }])
      expect(prisma.orm.public.Notification.deleteAndCount).toHaveBeenCalled()
      expect(queryWhere(prisma.orm.public.Notification.deleteAndCount)).toEqual(
        {
          createdAt: { lt: expect.any(Object) },
          isRead: true,
        },
      )
      expect(
        evaluateFieldWhereCallbacks(
          prisma.orm.public.Notification.deleteAndCount,
          "createdAt",
        ),
      ).toEqual([{ createdAt: { lt: expect.any(Date) } }])
      expect(prisma.orm.public.SecurityAlert.deleteAndCount).toHaveBeenCalled()
      expect(
        queryWhere(prisma.orm.public.SecurityAlert.deleteAndCount),
      ).toEqual({
        createdAt: { lt: expect.any(Object) },
        read: true,
      })
      expect(
        evaluateFieldWhereCallbacks(
          prisma.orm.public.SecurityAlert.deleteAndCount,
          "createdAt",
        ),
      ).toEqual([{ createdAt: { lt: expect.any(Date) } }])
      expect(prisma.orm.public.AuditLog.deleteAndCount).toHaveBeenCalled()
      expect(
        evaluateFieldWhereCallbacks(
          prisma.orm.public.AuditLog.deleteAndCount,
          "timestamp",
        ),
      ).toEqual([{ timestamp: { lt: expect.any(Date) } }])
      // No doctors expired or expiring → no license audit entry
      expect(prisma.orm.public.AuditLog.create).not.toHaveBeenCalled()
    })

    it("should use configured retention windows for notifications", async () => {
      config.get.mockImplementation((key: string) =>
        key === "RETENTION_NOTIFICATIONS_DAYS" ? 30 : undefined,
      )
      prisma.orm.public.Verification.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.Notification.deleteAndCount.mockResolvedValue(5)
      prisma.orm.public.SecurityAlert.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.AuditLog.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.DoctorProfile.all.mockResolvedValue([])

      await service.purgeOldRecords()

      expect(config.get).toHaveBeenCalledWith("RETENTION_NOTIFICATIONS_DAYS")
      expect(queryWhere(prisma.orm.public.Notification.deleteAndCount)).toEqual(
        {
          createdAt: { lt: expect.any(Object) },
          isRead: true,
        },
      )
      expect(
        evaluateFieldWhereCallbacks(
          prisma.orm.public.Notification.deleteAndCount,
          "createdAt",
        ),
      ).toEqual([{ createdAt: { lt: expect.any(Date) } }])
    })
  })

  describe("license verification", () => {
    it("should deactivate expired doctors, cancel their future appointments and notify them", async () => {
      const expired = [
        {
          id: "doc-1",
          userId: "u1",
          prcLicenseExpiry: new Date("2025-01-01T00:00:00.000Z"),
        },
      ]
      prisma.orm.public.DoctorProfile.all.mockResolvedValueOnce(expired)
      prisma.orm.public.DoctorProfile.all.mockResolvedValueOnce([])
      prisma.orm.public.Appointment.all.mockResolvedValue([
        {
          id: "apt-1",
          patientId: "pat-1",
          doctor: { user: { name: "Dr. Cruz" } },
        },
      ])
      prisma.orm.public.Appointment.updateAndCount.mockResolvedValue(1)
      prisma.orm.public.Verification.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.Notification.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.SecurityAlert.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.AuditLog.deleteAndCount.mockResolvedValue(0)

      await service.purgeOldRecords()

      expect(prisma.orm.public.DoctorProfile.updateFirst).toHaveBeenCalledWith({
        isApproved: false,
      })
      expect(queryWhere(prisma.orm.public.DoctorProfile.updateFirst)).toEqual({
        id: "doc-1",
      })
      // Future bookings cancelled
      expect(prisma.orm.public.Appointment.updateAndCount).toHaveBeenCalledWith(
        {
          status: "CANCELLED",
        },
      )
      expect(queryWhere(prisma.orm.public.Appointment.updateAndCount)).toEqual({
        id: { in: ["apt-1"] },
      })
      // The affected patient is told why
      expect(prisma.orm.public.Notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "pat-1",
          type: "APPOINTMENT_CANCELLED",
          title: "Appointment Cancelled — Doctor License Expired",
        }),
      )
      // The doctor is told their profile was deactivated
      expect(prisma.orm.public.Notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "u1",
          type: "APPOINTMENT_CANCELLED",
          title: "License Expired — Profile Deactivated",
        }),
      )
      // Expired > 0 → audit entry recorded
      expect(prisma.orm.public.AuditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "LICENSE_VERIFICATION",
          reason: expect.stringContaining("Deactivated 1 expired"),
        }),
      )
    })

    it("should warn expiring doctors only once (deduped across daily runs)", async () => {
      prisma.orm.public.DoctorProfile.all.mockResolvedValueOnce([])
      prisma.orm.public.DoctorProfile.all.mockResolvedValueOnce([
        {
          id: "doc-2",
          userId: "u2",
          prcLicenseExpiry: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      ])
      prisma.orm.public.Notification.first.mockResolvedValue(null)
      prisma.orm.public.Verification.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.Notification.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.SecurityAlert.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.AuditLog.deleteAndCount.mockResolvedValue(0)

      await service.purgeOldRecords()

      expect(prisma.orm.public.DoctorProfile.updateFirst).not.toHaveBeenCalled()
      expect(prisma.orm.public.Notification.create).toHaveBeenCalledTimes(1)
      expect(prisma.orm.public.Notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "u2",
          type: "APPOINTMENT_REMINDER",
          title: "PRC License Expiring Soon",
        }),
      )
      expect(prisma.orm.public.AuditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: expect.stringContaining("warned 1 expiring doctors"),
        }),
      )
    })

    it("skips the expiring-soon warning when one was already sent recently", async () => {
      prisma.orm.public.DoctorProfile.all.mockResolvedValueOnce([])
      prisma.orm.public.DoctorProfile.all.mockResolvedValueOnce([
        {
          id: "doc-3",
          userId: "u3",
          prcLicenseExpiry: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
        },
      ])
      prisma.orm.public.Notification.first.mockResolvedValue({ id: "n-1" })
      prisma.orm.public.Verification.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.Notification.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.SecurityAlert.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.AuditLog.deleteAndCount.mockResolvedValue(0)

      await service.purgeOldRecords()

      expect(prisma.orm.public.Notification.create).not.toHaveBeenCalled()
      // Already warned → no new license audit entry
      expect(prisma.orm.public.AuditLog.create).not.toHaveBeenCalled()
    })

    it("should not create a license audit entry when nothing needs attention", async () => {
      prisma.orm.public.DoctorProfile.all.mockResolvedValue([])
      prisma.orm.public.Verification.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.Notification.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.SecurityAlert.deleteAndCount.mockResolvedValue(0)
      prisma.orm.public.AuditLog.deleteAndCount.mockResolvedValue(0)

      await service.purgeOldRecords()

      expect(prisma.orm.public.AuditLog.create).not.toHaveBeenCalled()
    })
  })
})
