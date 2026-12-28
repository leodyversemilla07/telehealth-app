import { NotFoundException } from "@nestjs/common"
import { Test, TestingModule } from "@nestjs/testing"
import { createPrisma8Mock, type Prisma8Mock } from "@test/mocks/prisma8"
import type { Mock } from "vitest"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { CacheService } from "../common/cache/cache.service"
import { DoctorsService } from "../doctors/doctors.service"
import { PrismaService } from "../prisma/prisma.service"
import { RedisService } from "../redis/redis.service"
import { UsersService } from "../users/users.service"
import { AdminService } from "./admin.service"

type MockService<T> = { [K in keyof T]: Mock }

type MockUsersService = MockService<
  Pick<
    UsersService,
    | "findAll"
    | "findById"
    | "updateProfile"
    | "banUser"
    | "unbanUser"
    | "setRole"
  >
>
type MockDoctorsService = MockService<
  Pick<DoctorsService, "findAll" | "approve" | "reject" | "verify" | "unverify">
>

describe("AdminService", () => {
  let service: AdminService
  let usersService: MockUsersService
  let doctorsService: MockDoctorsService
  let prisma: Prisma8Mock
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
    const usersMock: MockUsersService = {
      findAll: vi.fn(),
      findById: vi.fn(),
      updateProfile: vi.fn(),
      banUser: vi.fn(),
      unbanUser: vi.fn(),
      setRole: vi.fn(),
    }

    const doctorsMock: MockDoctorsService = {
      findAll: vi.fn(),
      approve: vi.fn(),
      reject: vi.fn(),
      verify: vi.fn(),
      unverify: vi.fn(),
    }

    const prismaMock = createPrisma8Mock()

    const auditLogsMock = { createLog: vi.fn() }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        CacheService,
        RedisService,
        { provide: UsersService, useValue: usersMock },
        { provide: DoctorsService, useValue: doctorsMock },
        { provide: PrismaService, useValue: prismaMock },
        { provide: AuditLogsService, useValue: auditLogsMock },
      ],
    }).compile()

    service = module.get<AdminService>(AdminService)
    usersService = usersMock
    doctorsService = doctorsMock
    prisma = prismaMock
  })

  // ─── User management ─────────────────────────────────────────────────

  describe("listUsers", () => {
    it("should delegate to usersService.findAll", async () => {
      const users = [{ id: "1", name: "Admin" }]
      usersService.findAll.mockResolvedValue(users)

      const result = await service.listUsers()
      expect(result).toEqual(users)
      expect(usersService.findAll).toHaveBeenCalled()
    })
  })

  describe("getUser", () => {
    it("should delegate to usersService.findById", async () => {
      const user = { id: "1", name: "Admin" }
      usersService.findById.mockResolvedValue(user)

      const result = await service.getUser("1")
      expect(result).toEqual(user)
    })

    it("should throw NotFoundException when user not found", async () => {
      usersService.findById.mockRejectedValue(new NotFoundException())

      await expect(service.getUser("missing")).rejects.toThrow(
        NotFoundException,
      )
    })
  })

  describe("banUser", () => {
    it("should delegate to usersService.banUser", async () => {
      const result = { id: "1", banned: true }
      usersService.banUser.mockResolvedValue(result)

      const banned = await service.banUser("actor-1", "target-1", {
        reason: "Spam",
      })
      expect(banned).toEqual(result)
      expect(usersService.banUser).toHaveBeenCalledWith("actor-1", "target-1", {
        reason: "Spam",
      })
    })
  })

  describe("setRole", () => {
    it("should delegate to usersService.setRole", async () => {
      const result = { id: "1", role: "DOCTOR" }
      usersService.setRole.mockResolvedValue(result)

      const updated = await service.setRole("actor-1", "target-1", "DOCTOR")
      expect(updated).toEqual(result)
      expect(usersService.setRole).toHaveBeenCalledWith(
        "actor-1",
        "target-1",
        "DOCTOR",
      )
    })
  })

  // ─── Doctor management ───────────────────────────────────────────────

  describe("listAllDoctors", () => {
    it("should delegate to doctorsService.findAll", async () => {
      const doctors = [{ id: "doc-1", isApproved: false }]
      doctorsService.findAll.mockResolvedValue(doctors)

      const result = await service.listAllDoctors()
      expect(result).toEqual(doctors)
    })
  })

  describe("approveDoctor", () => {
    it("should delegate to doctorsService.approve", async () => {
      const result = { id: "doc-1", isApproved: true }
      doctorsService.approve.mockResolvedValue(result)

      const approved = await service.approveDoctor("doc-1", "admin-1")
      expect(approved).toEqual(result)
    })
  })

  describe("rejectDoctor", () => {
    it("should delegate to doctorsService.reject", async () => {
      const result = { id: "doc-1", isApproved: false }
      doctorsService.reject.mockResolvedValue(result)

      const rejected = await service.rejectDoctor("doc-1", "admin-1")
      expect(rejected).toEqual(result)
      expect(doctorsService.reject).toHaveBeenCalledWith("doc-1", undefined)
    })

    it("should pass the rejection reason through", async () => {
      doctorsService.reject.mockResolvedValue({ id: "doc-1" })

      await service.rejectDoctor("doc-1", "admin-1", "Invalid PRC number")
      expect(doctorsService.reject).toHaveBeenCalledWith(
        "doc-1",
        "Invalid PRC number",
      )
    })
  })

  describe("verifyDoctor", () => {
    it("should delegate to doctorsService.verify", async () => {
      const result = { id: "doc-1", isVerified: true }
      doctorsService.verify.mockResolvedValue(result)

      const verified = await service.verifyDoctor("doc-1", "admin-1")
      expect(verified).toEqual(result)
      expect(doctorsService.verify).toHaveBeenCalledWith("doc-1")
    })
  })

  describe("unverifyDoctor", () => {
    it("should delegate to doctorsService.unverify", async () => {
      const result = { id: "doc-1", isVerified: false }
      doctorsService.unverify.mockResolvedValue(result)

      const unverified = await service.unverifyDoctor("doc-1", "admin-1")
      expect(unverified).toEqual(result)
      expect(doctorsService.unverify).toHaveBeenCalledWith("doc-1")
    })
  })

  // ─── Dashboard stats ─────────────────────────────────────────────────

  describe("getDashboardStats", () => {
    it("should aggregate counts from Prisma", async () => {
      // Mock all 8 Promise.all queries
      prisma.orm.public.User.aggregate
        .mockResolvedValueOnce({ count: 100 }) // totalUsers
        .mockResolvedValueOnce({ count: 70 }) // totalPatients
        .mockResolvedValueOnce({ count: 3 }) // bannedUsers
      prisma.orm.public.DoctorProfile.aggregate
        .mockResolvedValueOnce({ count: 30 }) // totalDoctors
        .mockResolvedValueOnce({ count: 5 }) // pendingDoctors
        .mockResolvedValueOnce({ count: 25 }) // approvedDoctors
      prisma.orm.public.Appointment.aggregate.mockResolvedValueOnce({
        count: 500,
      }) // totalAppointments
      prisma.orm.public.Appointment.all.mockResolvedValueOnce([]) // recentAppointments

      const stats = await service.getDashboardStats()

      expect(stats).toEqual({
        totalUsers: 100,
        totalDoctors: 30,
        totalPatients: 70,
        totalAppointments: 500,
        pendingDoctors: 5,
        approvedDoctors: 25,
        bannedUsers: 3,
        recentAppointments: [],
      })

      // Verify all queries ran in parallel (Promise.all)
      expect(prisma.orm.public.User.aggregate).toHaveBeenCalledTimes(3)
      expect(prisma.orm.public.DoctorProfile.aggregate).toHaveBeenCalledTimes(3)
      expect(prisma.orm.public.Appointment.aggregate).toHaveBeenCalledTimes(1)
      expect(prisma.orm.public.Appointment.all).toHaveBeenCalledTimes(1)
    })
  })
})
