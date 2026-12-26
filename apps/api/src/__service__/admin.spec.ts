import { ForbiddenException, NotFoundException } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryContext,
  queryWhere,
  whereArgs,
} from "@test/mocks/prisma8"
import { AdminService } from "../admin/admin.service"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { CacheService } from "../common/cache/cache.service"
import { DoctorsService } from "../doctors/doctors.service"
import { NotificationsService } from "../notifications/notifications.service"
import { PrismaService } from "../prisma/prisma.service"
import { RedisService } from "../redis/redis.service"
import { SecurityAlertsService } from "../security-alerts/security-alerts.service"
import { UsersService } from "../users/users.service"

/**
 * Evaluate the raw `where` callbacks for one field. `queryWhere` normalizes
 * `Date` values to `{}`, so this helper preserves the exact instant values.
 */
function evaluateFieldWhereCallbacks(
  terminalMock: jest.Mock,
  field: string,
  callIndex = -1,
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

  return (whereArgs(terminalMock, callIndex) as unknown[])
    .filter(
      (predicate): predicate is (record: unknown) => unknown =>
        typeof predicate === "function",
    )
    .map((predicate) => predicate(fieldProxy))
}

describe("AdminService (service-level, mocked Prisma)", () => {
  let service: AdminService
  let prisma: Prisma8Mock
  let usersServiceMock: {
    findAll: jest.Mock
    findById: jest.Mock
    setRole: jest.Mock
    updateProfile: jest.Mock
    banUser: jest.Mock
    unbanUser: jest.Mock
  }
  let doctorsServiceMock: {
    findAll: jest.Mock
    approve: jest.Mock
    reject: jest.Mock
  }
  const originalRedisUrl = process.env.REDIS_URL

  afterEach(() => {
    if (originalRedisUrl === undefined) {
      delete process.env.REDIS_URL
    } else {
      process.env.REDIS_URL = originalRedisUrl
    }
  })

  beforeEach(async () => {
    delete process.env.REDIS_URL
    prisma = createPrisma8Mock()

    usersServiceMock = {
      findAll: jest.fn(),
      findById: jest.fn(),
      setRole: jest.fn(),
      updateProfile: jest.fn(),
      banUser: jest.fn(),
      unbanUser: jest.fn(),
    }

    doctorsServiceMock = {
      findAll: jest.fn(),
      approve: jest.fn(),
      reject: jest.fn(),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        CacheService,
        RedisService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditLogsService, useValue: { createLog: jest.fn() } },
        {
          provide: NotificationsService,
          useValue: { createNotification: jest.fn() },
        },
        {
          provide: SecurityAlertsService,
          useValue: { createAlert: jest.fn() },
        },
        { provide: UsersService, useValue: usersServiceMock },
        { provide: DoctorsService, useValue: doctorsServiceMock },
      ],
    }).compile()

    service = module.get(AdminService)
  })

  describe("getDashboardStats()", () => {
    it("should return aggregated dashboard statistics", async () => {
      prisma.orm.public.User.aggregate
        .mockResolvedValueOnce({ count: 100 }) // totalUsers
        .mockResolvedValueOnce({ count: 50 }) // totalPatients
        .mockResolvedValueOnce({ count: 5 }) // bannedUsers
      prisma.orm.public.DoctorProfile.aggregate
        .mockResolvedValueOnce({ count: 20 }) // totalDoctors
        .mockResolvedValueOnce({ count: 3 }) // pendingDoctors
        .mockResolvedValueOnce({ count: 17 }) // approvedDoctors
      prisma.orm.public.Appointment.aggregate.mockResolvedValueOnce({
        count: 500,
      })
      prisma.orm.public.Appointment.all.mockResolvedValueOnce([])

      const stats = await service.getDashboardStats()

      expect(stats.totalUsers).toBe(100)
      expect(stats.totalDoctors).toBe(20)
      expect(stats.totalPatients).toBe(50)
      expect(stats.totalAppointments).toBe(500)
      expect(stats.pendingDoctors).toBe(3)
      expect(stats.approvedDoctors).toBe(17)
      expect(stats.bannedUsers).toBe(5)
      expect(stats.recentAppointments).toEqual([])
    })
  })

  describe("setRole()", () => {
    it("should delegate to usersService.setRole", async () => {
      usersServiceMock.setRole.mockResolvedValue({
        id: "target-1",
        role: "DOCTOR",
      })

      const result = await service.setRole("admin-1", "target-1", "DOCTOR")

      expect(usersServiceMock.setRole).toHaveBeenCalledWith(
        "admin-1",
        "target-1",
        "DOCTOR",
      )
      expect(result.role).toBe("DOCTOR")
    })

    it("should propagate NotFoundException from usersService", async () => {
      usersServiceMock.setRole.mockRejectedValue(
        new NotFoundException("User not found"),
      )

      await expect(
        service.setRole("admin-1", "nonexistent", "DOCTOR"),
      ).rejects.toThrow(NotFoundException)
    })

    it("should propagate ForbiddenException from usersService", async () => {
      usersServiceMock.setRole.mockRejectedValue(
        new ForbiddenException("Cannot set admin role"),
      )

      await expect(
        service.setRole("admin-1", "target-1", "ADMIN"),
      ).rejects.toThrow(ForbiddenException)
    })
  })

  describe("approveDoctor()", () => {
    it("should delegate to doctorsService.approve", async () => {
      doctorsServiceMock.approve.mockResolvedValue({
        id: "doc-1",
        isApproved: true,
      })

      const result = await service.approveDoctor("doc-1", "admin-1")

      expect(doctorsServiceMock.approve).toHaveBeenCalledWith("doc-1")
      expect(result.isApproved).toBe(true)
    })

    it("should propagate NotFoundException from doctorsService", async () => {
      doctorsServiceMock.approve.mockRejectedValue(
        new NotFoundException("Doctor not found"),
      )

      await expect(
        service.approveDoctor("nonexistent", "admin-1"),
      ).rejects.toThrow(NotFoundException)
    })
  })

  describe("getReports()", () => {
    it("should return aggregated report data", async () => {
      prisma.orm.public.Appointment.aggregate
        .mockResolvedValueOnce([
          { status: "COMPLETED", count: 300 },
          { status: "CANCELLED", count: 50 },
        ])
        .mockResolvedValueOnce([
          { type: "VIDEO", count: 350 },
          { type: "PHONE", count: 100 },
        ])
        .mockResolvedValueOnce({ count: 500 }) // total
        .mockResolvedValueOnce({ count: 300 }) // completed
        .mockResolvedValueOnce({ count: 50 }) // cancelled
      prisma.orm.public.User.aggregate.mockResolvedValueOnce([
        { role: "PATIENT", count: 80 },
        { role: "DOCTOR", count: 15 },
        { role: "ADMIN", count: 5 },
      ])
      prisma.orm.public.AuditLog.aggregate
        .mockResolvedValueOnce([]) // by action
        .mockResolvedValueOnce({ count: 0 }) // total audit logs
      prisma.orm.public.AuditLog.all.mockResolvedValueOnce([]) // recent audit logs

      const reports = await service.getReports()

      expect(reports).toHaveProperty("appointmentsByStatus")
      expect(reports).toHaveProperty("appointmentsByType")
      expect(reports).toHaveProperty("usersByRole")
      expect(reports.totalAppointments).toBe(500)
      expect(reports.completedAppointments).toBe(300)
      expect(reports.cancelledAppointments).toBe(50)
      expect(reports.completionRate).toBe(60)
      expect(reports.cancellationRate).toBe(10)
    })

    it("should scope the appointment and audit metrics to the requested PHT day range", async () => {
      prisma.orm.public.Appointment.aggregate
        .mockResolvedValueOnce([]) // by status
        .mockResolvedValueOnce([]) // by type
      prisma.orm.public.User.aggregate.mockResolvedValueOnce([])
      prisma.orm.public.AuditLog.aggregate
        .mockResolvedValueOnce([]) // by action
        .mockResolvedValueOnce({ count: 0 }) // total audit logs

      await service.getReports("2026-11-22", "2026-11-22")

      // 2026-11-22 00:00 PHT = 2026-11-21T16:00:00Z; the day ends at
      // 2026-11-23 00:00 PHT = 2026-11-22T16:00:00Z (exclusive).
      const expectedRange = {
        gte: new Date("2026-11-21T16:00:00.000Z"),
        lt: new Date("2026-11-22T16:00:00.000Z"),
      }
      const expectedStartTimeCallbacks = [
        { startTime: { gte: expectedRange.gte } },
        { startTime: { lt: expectedRange.lt } },
      ]
      const expectedTimestampCallbacks = [
        { timestamp: { gte: expectedRange.gte } },
        { timestamp: { lt: expectedRange.lt } },
      ]

      const appointmentAggregate = prisma.orm.public.Appointment.aggregate
      expect(queryContext(appointmentAggregate, 0).groupBy).toEqual([
        ["status"],
      ])
      expect(
        evaluateFieldWhereCallbacks(appointmentAggregate, "startTime", 0),
      ).toEqual(expectedStartTimeCallbacks)
      expect(queryContext(appointmentAggregate, 1).groupBy).toEqual([["type"]])
      expect(
        evaluateFieldWhereCallbacks(appointmentAggregate, "startTime", 1),
      ).toEqual(expectedStartTimeCallbacks)
      expect(
        evaluateFieldWhereCallbacks(appointmentAggregate, "startTime", 2),
      ).toEqual(expectedStartTimeCallbacks)
      expect(
        evaluateFieldWhereCallbacks(appointmentAggregate, "startTime", 3),
      ).toEqual(expectedStartTimeCallbacks)
      expect(queryWhere(appointmentAggregate, 3)).toEqual({
        startTime: { gte: expect.any(Object), lt: expect.any(Object) },
        status: "COMPLETED",
      })
      expect(
        evaluateFieldWhereCallbacks(appointmentAggregate, "startTime", 4),
      ).toEqual(expectedStartTimeCallbacks)
      expect(queryWhere(appointmentAggregate, 4)).toEqual({
        startTime: { gte: expect.any(Object), lt: expect.any(Object) },
        status: "CANCELLED",
      })

      const auditAggregate = prisma.orm.public.AuditLog.aggregate
      expect(queryContext(auditAggregate, 0).groupBy).toEqual([["action"]])
      expect(
        evaluateFieldWhereCallbacks(auditAggregate, "timestamp", 0),
      ).toEqual(expectedTimestampCallbacks)
      expect(
        evaluateFieldWhereCallbacks(auditAggregate, "timestamp", 1),
      ).toEqual(expectedTimestampCallbacks)

      // Role counts are a platform-wide snapshot and stay unscoped.
      const userAggregate = prisma.orm.public.User.aggregate
      expect(queryContext(userAggregate, 0).groupBy).toEqual([["role"]])
      expect(queryWhere(userAggregate, 0)).toEqual({})
    })
  })
})
