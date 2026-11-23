import { NotFoundException } from "@nestjs/common"
import { Test, TestingModule } from "@nestjs/testing"
import { CacheService } from "../common/cache/cache.service"
import { PrismaService } from "../prisma/prisma.service"
import { RedisService } from "../redis/redis.service"
import { DoctorsService } from "./doctors.service"

type MockPrisma = {
  doctorProfile: {
    findUnique: jest.Mock
    findFirst: jest.Mock
    findMany: jest.Mock
    update: jest.Mock
    create: jest.Mock
    count: jest.Mock
  }
  user: {
    findUnique: jest.Mock
    findMany: jest.Mock
    update: jest.Mock
  }
  review: {
    groupBy: jest.Mock
  }
  $transaction: jest.Mock
}

describe("DoctorsService", () => {
  let service: DoctorsService
  let prisma: MockPrisma
  const originalRedisUrl = process.env.REDIS_URL

  afterEach(() => {
    if (originalRedisUrl === undefined) {
      delete process.env.REDIS_URL
    } else {
      process.env.REDIS_URL = originalRedisUrl
    }
  })

  function buildMock(): MockPrisma {
    return {
      doctorProfile: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        create: jest.fn(),
        count: jest.fn(),
      },
      user: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      review: {
        groupBy: jest.fn(),
      },
      $transaction: jest.fn(),
    }
  }

  beforeEach(async () => {
    delete process.env.REDIS_URL
    const prismaMock = buildMock()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DoctorsService,
        CacheService,
        RedisService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile()

    service = module.get<DoctorsService>(DoctorsService)
    prisma = prismaMock

    // Default mock for review.groupBy (used by findApproved and findById)
    prisma.review.groupBy.mockResolvedValue([])
  })

  // ─── findApproved ─────────────────────────────────────────────────────

  describe("findApproved", () => {
    it("should return only approved doctors when no filters", async () => {
      const doctors = [
        {
          id: "doc-1",
          specialty: "Cardiology",
          isApproved: true,
          _count: { reviews: 2 },
          user: { name: "Dr. Cruz" },
        },
        {
          id: "doc-2",
          specialty: "Dermatology",
          isApproved: true,
          _count: { reviews: 0 },
          user: { name: "Dr. Reyes" },
        },
      ]
      prisma.doctorProfile.findMany.mockResolvedValue(doctors)
      prisma.review.groupBy.mockResolvedValue([
        { doctorId: "doc-1", _avg: { rating: 4.5 } },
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
      prisma.doctorProfile.findMany.mockResolvedValue([])
      prisma.review.groupBy.mockResolvedValue([])

      await service.findApproved()

      const callArgs = prisma.doctorProfile.findMany.mock.calls[0][0]
      const userSelect = (
        callArgs as { select: { user: { select: Record<string, unknown> } } }
      ).select.user.select
      expect(userSelect).not.toHaveProperty("email")
      expect(userSelect).toHaveProperty("name")
    })

    it("should filter by specialty when provided", async () => {
      prisma.doctorProfile.findMany.mockResolvedValue([])

      await service.findApproved({ specialty: "Cardiology" })

      expect(prisma.doctorProfile.findMany).toHaveBeenCalled()
    })

    it("should search by name when search term provided", async () => {
      prisma.doctorProfile.findMany.mockResolvedValue([])

      await service.findApproved({ search: "Cruz" })

      expect(prisma.doctorProfile.findMany).toHaveBeenCalled()
      const call = prisma.doctorProfile.findMany.mock.calls[0][0]
      expect(JSON.stringify(call)).toContain("Cruz")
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

      prisma.user.findUnique.mockResolvedValue({ id: "user-1" })
      prisma.doctorProfile.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
      prisma.$transaction.mockImplementation(async (callback) =>
        callback({
          user: { update: prisma.user.update },
          doctorProfile: { create: prisma.doctorProfile.create },
        }),
      )
      prisma.doctorProfile.create.mockResolvedValue(created)

      await expect(service.register("user-1", dto)).resolves.toEqual({
        ...created,
        pricePerVisit: 500,
      })
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: "user-1" },
        data: { role: "DOCTOR" },
      })
      expect(prisma.doctorProfile.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: "user-1",
            isApproved: false,
          }),
        }),
      )
    })
  })

  // ─── findById ─────────────────────────────────────────────────────────

  describe("findById", () => {
    it("should throw NotFoundException if doctor not found", async () => {
      prisma.doctorProfile.findFirst.mockResolvedValue(null)

      await expect(service.findById("nonexistent")).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should return doctor when found", async () => {
      const profile = {
        id: "doc-1",
        specialty: "Cardiology",
        isApproved: true,
        _count: { reviews: 5 },
      }
      prisma.doctorProfile.findFirst.mockResolvedValue(profile)
      prisma.review.groupBy.mockResolvedValue([
        { doctorId: "doc-1", _avg: { rating: 4.2 } },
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
      prisma.doctorProfile.findUnique.mockResolvedValue(null)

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
      prisma.doctorProfile.findUnique.mockResolvedValue(profile)

      const result = await service.findByUserId("user-1")
      expect(result).toEqual({ ...profile, pricePerVisit: 500 })
    })
  })

  // ─── approve ──────────────────────────────────────────────────────────

  describe("approve", () => {
    it("should throw NotFoundException if doctor not found", async () => {
      prisma.doctorProfile.findUnique.mockResolvedValue(null)

      await expect(service.approve("nonexistent")).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should update isApproved to true", async () => {
      const profile = { id: "doc-1", isApproved: false }
      const updated = { id: "doc-1", isApproved: true, pricePerVisit: "750" }
      prisma.doctorProfile.findUnique.mockResolvedValue(profile)
      prisma.doctorProfile.update.mockResolvedValue(updated)

      const result = await service.approve("doc-1")
      expect(result).toEqual({ ...updated, pricePerVisit: 750 })
      expect(prisma.doctorProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { isApproved: true } }),
      )
    })
  })

  // ─── reject ───────────────────────────────────────────────────────────

  describe("reject", () => {
    it("should throw NotFoundException if doctor not found", async () => {
      prisma.doctorProfile.findUnique.mockResolvedValue(null)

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
      prisma.doctorProfile.findUnique.mockResolvedValue(profile)
      prisma.doctorProfile.update.mockResolvedValue(updated)

      const result = await service.reject(
        "doc-1",
        "PRC number could not be validated",
      )
      expect(result).toEqual({ ...updated, pricePerVisit: 750 })
      expect(prisma.doctorProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            isApproved: false,
            rejectionReason: "PRC number could not be validated",
            isVerified: false,
            verifiedAt: null,
          },
        }),
      )
    })
  })

  // ─── verify / unverify ───────────────────────────────────────────────

  describe("verify", () => {
    it("should set isVerified with a verifiedAt timestamp", async () => {
      prisma.doctorProfile.findUnique.mockResolvedValue({ id: "doc-1" })
      prisma.doctorProfile.update.mockResolvedValue({ id: "doc-1" })

      await service.verify("doc-1")
      expect(prisma.doctorProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isVerified: true }),
        }),
      )
    })
  })

  describe("unverify", () => {
    it("should clear isVerified and verifiedAt", async () => {
      prisma.doctorProfile.findUnique.mockResolvedValue({ id: "doc-1" })
      prisma.doctorProfile.update.mockResolvedValue({ id: "doc-1" })

      await service.unverify("doc-1")
      expect(prisma.doctorProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { isVerified: false, verifiedAt: null },
        }),
      )
    })
  })

  describe("findAll", () => {
    beforeEach(() => {
      prisma.doctorProfile.findMany.mockResolvedValue([])
      prisma.doctorProfile.count.mockResolvedValue(0)
    })

    it("should filter by a case-insensitive search term", async () => {
      await service.findAll(25, 0, { search: "santos" })

      expect(prisma.doctorProfile.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            OR: [
              { specialty: { contains: "santos", mode: "insensitive" } },
              { prcLicenseNumber: { contains: "santos", mode: "insensitive" } },
              { user: { email: { contains: "santos", mode: "insensitive" } } },
              { user: { name: { contains: "santos", mode: "insensitive" } } },
            ],
          },
          take: 25,
          skip: 0,
        }),
      )
    })

    it("should map PENDING to unapproved profiles without a reason", async () => {
      await service.findAll(50, 0, { status: "PENDING" })

      expect(prisma.doctorProfile.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isApproved: false, rejectionReason: null },
        }),
      )
    })

    it("should map REJECTED to unapproved profiles carrying a reason", async () => {
      await service.findAll(50, 0, { status: "REJECTED" })

      expect(prisma.doctorProfile.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isApproved: false, rejectionReason: { not: null } },
        }),
      )
    })

    it("should map APPROVED to approved profiles", async () => {
      await service.findAll(50, 0, { status: "APPROVED" })

      expect(prisma.doctorProfile.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { isApproved: true } }),
      )
    })

    it("should return status counts that ignore the selected status", async () => {
      prisma.doctorProfile.count
        .mockResolvedValueOnce(3) // total (filtered by status)
        .mockResolvedValueOnce(4) // pending
        .mockResolvedValueOnce(5) // approved
        .mockResolvedValueOnce(6) // rejected

      const result = await service.findAll(50, 0, { status: "PENDING" })

      expect(result.statusCounts).toEqual({
        PENDING: 4,
        APPROVED: 5,
        REJECTED: 6,
      })
      // The facet must ignore the selected status so the pills stay stable.
      expect(prisma.doctorProfile.count).toHaveBeenCalledWith({
        where: { isApproved: true },
      })
    })
  })
})
