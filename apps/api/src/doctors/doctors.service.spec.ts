import { NotFoundException } from "@nestjs/common"
import { Test, TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryInclude,
  queryLimit,
  queryOffset,
  queryWhere,
} from "@test/mocks/prisma8"
import { CacheService } from "../common/cache/cache.service"
import { PrismaService } from "../prisma/prisma.service"
import { RedisService } from "../redis/redis.service"
import { DoctorsService } from "./doctors.service"

describe("DoctorsService", () => {
  let service: DoctorsService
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
    const prismaMock = createPrisma8Mock()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DoctorsService,
        CacheService,
        RedisService,
        {
          provide: PrismaService,
          useValue: prismaMock as unknown as PrismaService,
        },
      ],
    }).compile()

    service = module.get<DoctorsService>(DoctorsService)
    prisma = prismaMock

    // Default mock for rating aggregates (used by findApproved and findById)
    prisma.orm.public.Review.aggregate.mockResolvedValue([])
  })

  // ─── findApproved ─────────────────────────────────────────────────────

  describe("findApproved", () => {
    it("should return only approved doctors when no filters", async () => {
      const doctors = [
        {
          id: "doc-1",
          specialty: "Cardiology",
          isApproved: true,
          user: { name: "Dr. Cruz" },
        },
        {
          id: "doc-2",
          specialty: "Dermatology",
          isApproved: true,
          user: { name: "Dr. Reyes" },
        },
      ]
      prisma.orm.public.DoctorProfile.all.mockResolvedValue(doctors)
      prisma.orm.public.Review.aggregate.mockResolvedValue([
        { doctorId: "doc-1", avgRating: 4.5, count: 2 },
      ])

      const result = await service.findApproved()
      expect(result).toHaveLength(2)
      expect(result[0]).toMatchObject({
        id: "doc-1",
        averageRating: 4.5,
        totalReviews: 2,
      })
      expect(result[1]).toMatchObject({
        id: "doc-2",
        averageRating: 0,
        totalReviews: 0,
      })
    })

    it("never requests the doctor's email on the public listing", async () => {
      prisma.orm.public.DoctorProfile.all.mockResolvedValue([])
      prisma.orm.public.Review.aggregate.mockResolvedValue([])

      await service.findApproved()

      const include = queryInclude(prisma.orm.public.DoctorProfile.all)
      const userSelect = (include.user as { select: string[] }).select
      expect(userSelect).not.toContain("email")
      expect(userSelect).toContain("name")
    })

    it("should filter by specialty when provided", async () => {
      prisma.orm.public.DoctorProfile.all.mockResolvedValue([])

      await service.findApproved({ specialty: "Cardiology" })

      expect(prisma.orm.public.DoctorProfile.all).toHaveBeenCalled()
      expect(queryWhere(prisma.orm.public.DoctorProfile.all)).toMatchObject({
        specialty: { ilike: "%Cardiology%" },
      })
    })

    it("should search by name when search term provided", async () => {
      prisma.orm.public.DoctorProfile.all.mockResolvedValue([])

      await service.findApproved({ search: "Cruz" })

      expect(prisma.orm.public.DoctorProfile.all).toHaveBeenCalled()
      const where = queryWhere(prisma.orm.public.DoctorProfile.all)
      expect(JSON.stringify(where)).toContain("Cruz")
    })
  })

  describe("register", () => {
    const dto = {
      specialty: "Cardiology",
      prcLicenseNumber: "PRC-123",
      prcLicenseExpiry: "2027-01-01",
      pricePerVisit: "500",
    }

    it("should create a pending profile and set the user role to doctor", async () => {
      const created = {
        id: "doc-1",
        userId: "user-1",
        isApproved: false,
        pricePerVisit: "500",
      }

      prisma.orm.public.User.first.mockResolvedValue({ id: "user-1" })
      prisma.orm.public.DoctorProfile.first
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
      prisma.orm.public.DoctorProfile.create.mockResolvedValue(created)

      await expect(service.register("user-1", dto)).resolves.toEqual({
        ...created,
        pricePerVisit: 500,
      })
      expect(prisma.orm.public.User.updateFirst).toHaveBeenCalledWith({
        role: "DOCTOR",
      })
      expect(queryWhere(prisma.orm.public.User.updateFirst)).toEqual({
        id: "user-1",
      })
      expect(prisma.orm.public.DoctorProfile.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "user-1",
          isApproved: false,
        }),
      )
    })
  })

  // ─── findById ─────────────────────────────────────────────────────────

  describe("findById", () => {
    it("should throw NotFoundException if doctor not found", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)

      await expect(service.findById("nonexistent")).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should return doctor when found", async () => {
      const profile = {
        id: "doc-1",
        specialty: "Cardiology",
        isApproved: true,
      }
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(profile)
      prisma.orm.public.Review.aggregate.mockResolvedValue([
        { doctorId: "doc-1", avgRating: 4.2, count: 5 },
      ])

      const result = await service.findById("doc-1")
      expect(result).toMatchObject({
        id: "doc-1",
        averageRating: 4.2,
        totalReviews: 5,
      })
    })
  })

  // ─── findByUserId ─────────────────────────────────────────────────────

  describe("findByUserId", () => {
    it("should throw NotFoundException if no doctor profile for user", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)

      await expect(service.findByUserId("user-no-doc")).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should return doctor profile when found (Decimal price normalized)", async () => {
      const profile = {
        id: "doc-1",
        userId: "user-1",
        specialty: "Cardiology",
        pricePerVisit: "500",
      }
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(profile)

      const result = await service.findByUserId("user-1")
      expect(result).toEqual({ ...profile, pricePerVisit: 500 })
    })
  })

  // ─── approve ──────────────────────────────────────────────────────────

  describe("approve", () => {
    it("should throw NotFoundException if doctor not found", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)

      await expect(service.approve("nonexistent")).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should update isApproved to true", async () => {
      const profile = { id: "doc-1", isApproved: false }
      const updated = { id: "doc-1", isApproved: true, pricePerVisit: "750" }
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(profile)
      prisma.orm.public.DoctorProfile.updateFirst.mockResolvedValue(updated)

      const result = await service.approve("doc-1")
      expect(result).toEqual({ ...updated, pricePerVisit: 750 })
      expect(prisma.orm.public.DoctorProfile.updateFirst).toHaveBeenCalledWith({
        isApproved: true,
      })
      expect(queryWhere(prisma.orm.public.DoctorProfile.updateFirst)).toEqual({
        id: "doc-1",
      })
    })
  })

  // ─── reject ───────────────────────────────────────────────────────────

  describe("reject", () => {
    it("should throw NotFoundException if doctor not found", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)

      await expect(service.reject("nonexistent")).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should unapprove and clear verification when rejected", async () => {
      const profile = { id: "doc-1", isApproved: true, isVerified: true }
      const updated = {
        id: "doc-1",
        isApproved: false,
        isVerified: false,
        rejectionReason: "PRC number could not be validated",
        pricePerVisit: "750",
      }
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(profile)
      prisma.orm.public.DoctorProfile.updateFirst.mockResolvedValue(updated)

      const result = await service.reject(
        "doc-1",
        "PRC number could not be validated",
      )
      expect(result).toEqual({ ...updated, pricePerVisit: 750 })
      expect(prisma.orm.public.DoctorProfile.updateFirst).toHaveBeenCalledWith({
        isApproved: false,
        rejectionReason: "PRC number could not be validated",
        isVerified: false,
        verifiedAt: null,
      })
      expect(queryWhere(prisma.orm.public.DoctorProfile.updateFirst)).toEqual({
        id: "doc-1",
      })
    })
  })

  // ─── verify / unverify ───────────────────────────────────────────────

  describe("verify", () => {
    it("should set isVerified with a verifiedAt timestamp", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
      prisma.orm.public.DoctorProfile.updateFirst.mockResolvedValue({
        id: "doc-1",
      })

      await service.verify("doc-1")
      expect(prisma.orm.public.DoctorProfile.updateFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          isVerified: true,
          verifiedAt: expect.any(Date),
        }),
      )
      expect(queryWhere(prisma.orm.public.DoctorProfile.updateFirst)).toEqual({
        id: "doc-1",
      })
    })
  })

  describe("unverify", () => {
    it("should clear isVerified and verifiedAt", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
      prisma.orm.public.DoctorProfile.updateFirst.mockResolvedValue({
        id: "doc-1",
      })

      await service.unverify("doc-1")
      expect(prisma.orm.public.DoctorProfile.updateFirst).toHaveBeenCalledWith({
        isVerified: false,
        verifiedAt: null,
      })
      expect(queryWhere(prisma.orm.public.DoctorProfile.updateFirst)).toEqual({
        id: "doc-1",
      })
    })
  })

  describe("findAll", () => {
    beforeEach(() => {
      prisma.orm.public.DoctorProfile.all.mockResolvedValue([])
      prisma.orm.public.DoctorProfile.aggregate.mockResolvedValue({ count: 0 })
    })

    it("should filter by a case-insensitive search term", async () => {
      await service.findAll(25, 0, { search: "santos" })

      expect(queryWhere(prisma.orm.public.DoctorProfile.all)).toEqual({
        OR: [
          { specialty: { ilike: "%santos%" } },
          { prcLicenseNumber: { ilike: "%santos%" } },
          {
            user: {
              some: {
                OR: [
                  { email: { ilike: "%santos%" } },
                  { name: { ilike: "%santos%" } },
                ],
              },
            },
          },
        ],
      })
      expect(queryLimit(prisma.orm.public.DoctorProfile.all)).toBe(25)
      expect(queryOffset(prisma.orm.public.DoctorProfile.all)).toBe(0)
    })

    it("should map PENDING to unapproved profiles without a reason", async () => {
      await service.findAll(50, 0, { status: "PENDING" })

      expect(queryWhere(prisma.orm.public.DoctorProfile.all)).toEqual({
        AND: [{ isApproved: false }, { rejectionReason: { isNull: true } }],
      })
    })

    it("should map REJECTED to unapproved profiles carrying a reason", async () => {
      await service.findAll(50, 0, { status: "REJECTED" })

      expect(queryWhere(prisma.orm.public.DoctorProfile.all)).toEqual({
        AND: [{ isApproved: false }, { rejectionReason: { isNotNull: true } }],
      })
    })

    it("should map APPROVED to approved profiles", async () => {
      await service.findAll(50, 0, { status: "APPROVED" })

      expect(queryWhere(prisma.orm.public.DoctorProfile.all)).toEqual({
        isApproved: true,
      })
    })

    it("should return status counts that ignore the selected status", async () => {
      prisma.orm.public.DoctorProfile.aggregate
        .mockResolvedValueOnce({ count: 3 }) // total (filtered by status)
        .mockResolvedValueOnce({ count: 4 }) // pending
        .mockResolvedValueOnce({ count: 5 }) // approved
        .mockResolvedValueOnce({ count: 6 }) // rejected

      const result = await service.findAll(50, 0, { status: "PENDING" })

      expect(result.statusCounts).toEqual({
        PENDING: 4,
        APPROVED: 5,
        REJECTED: 6,
      })
      expect(prisma.orm.public.DoctorProfile.aggregate).toHaveBeenCalledTimes(4)
      // The facet must ignore the selected status so the pills stay stable.
      expect(queryWhere(prisma.orm.public.DoctorProfile.aggregate, 2)).toEqual({
        isApproved: true,
      })
    })
  })
})
