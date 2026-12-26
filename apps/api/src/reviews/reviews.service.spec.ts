import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryInclude,
  queryOrderBy,
  queryWhere,
} from "@test/mocks/prisma8"
import { PrismaService } from "../prisma/prisma.service"
import { ReviewsService } from "./reviews.service"

describe("ReviewsService", () => {
  let service: ReviewsService
  let prisma: Prisma8Mock

  beforeEach(async () => {
    prisma = createPrisma8Mock()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReviewsService,
        {
          provide: PrismaService,
          useValue: prisma as unknown as PrismaService,
        },
      ],
    }).compile()

    service = module.get<ReviewsService>(ReviewsService)
  })

  describe("createReview", () => {
    it("should reject rating below 1", async () => {
      await expect(
        service.createReview("patient-1", "apt-1", 0),
      ).rejects.toThrow(BadRequestException)
    })

    it("should reject rating above 5", async () => {
      await expect(
        service.createReview("patient-1", "apt-1", 6),
      ).rejects.toThrow(BadRequestException)
    })

    it("should throw when appointment not found", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(
        service.createReview("patient-1", "missing", 5),
      ).rejects.toThrow(NotFoundException)

      expect(queryWhere(prisma.orm.public.Appointment.first)).toEqual({
        id: "missing",
      })
      expect(queryInclude(prisma.orm.public.Appointment.first)).toEqual({
        reviews: true,
      })
    })

    it("should throw when patient is not the owner", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        patientId: "other-patient",
        doctorId: "doc-1",
        status: "COMPLETED",
        reviews: [],
      })

      await expect(
        service.createReview("wrong-patient", "apt-1", 5),
      ).rejects.toThrow(ForbiddenException)
    })

    it("should throw when appointment is not completed", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        patientId: "patient-1",
        doctorId: "doc-1",
        status: "BOOKED",
        reviews: [],
      })

      await expect(
        service.createReview("patient-1", "apt-1", 5),
      ).rejects.toThrow(BadRequestException)
    })

    it("should throw when already reviewed", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        patientId: "patient-1",
        doctorId: "doc-1",
        status: "COMPLETED",
        reviews: [{ id: "existing-review" }],
      })

      await expect(
        service.createReview("patient-1", "apt-1", 5),
      ).rejects.toThrow(ConflictException)
    })

    it("should create review when all checks pass", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        patientId: "patient-1",
        doctorId: "doc-1",
        status: "COMPLETED",
        reviews: [],
      })
      prisma.orm.public.Review.create.mockResolvedValue({
        id: "rev-1",
        patientId: "patient-1",
        doctorId: "doc-1",
        appointmentId: "apt-1",
        rating: 4,
        comment: "Great doctor",
      })

      const result = await service.createReview(
        "patient-1",
        "apt-1",
        4,
        "Great doctor",
      )

      expect(result).toEqual(expect.objectContaining({ id: "rev-1" }))
      expect(queryInclude(prisma.orm.public.Review.create)).toEqual({
        patient: { select: ["id", "name", "email"] },
      })
      expect(prisma.orm.public.Review.create).toHaveBeenCalledWith(
        expect.objectContaining({
          patientId: "patient-1",
          doctorId: "doc-1",
          rating: 4,
          comment: "Great doctor",
        }),
      )
    })
  })

  describe("getDoctorReviews", () => {
    it("should return empty stats when no reviews", async () => {
      prisma.orm.public.Review.all.mockResolvedValue([])
      prisma.orm.public.Review.aggregate
        .mockResolvedValueOnce({ count: 0 })
        .mockResolvedValueOnce({ avgRating: null })

      const result = await service.getDoctorReviews("doc-1")

      expect(result).toEqual({
        items: [],
        total: 0,
        limit: 50,
        offset: 0,
        averageRating: 0,
      })
      expect(queryWhere(prisma.orm.public.Review.all)).toEqual({
        doctorId: "doc-1",
      })
      expect(queryOrderBy(prisma.orm.public.Review.all)).toEqual({
        createdAt: "desc",
      })
      expect(queryWhere(prisma.orm.public.Review.aggregate, 0)).toEqual({
        doctorId: "doc-1",
      })
      expect(queryWhere(prisma.orm.public.Review.aggregate, 1)).toEqual({
        doctorId: "doc-1",
      })
    })

    it("should calculate average rating correctly", async () => {
      prisma.orm.public.Review.all.mockResolvedValue([
        { rating: 5, patient: { id: "p1", name: "A", image: null } },
        { rating: 4, patient: { id: "p2", name: "B", image: null } },
      ])
      prisma.orm.public.Review.aggregate
        .mockResolvedValueOnce({ count: 2 })
        .mockResolvedValueOnce({ avgRating: 4.5 })

      const result = await service.getDoctorReviews("doc-1")

      expect(result.averageRating).toBe(4.5)
      expect(result.total).toBe(2)
      expect(result.items).toHaveLength(2)
    })
  })

  describe("getPatientReviews", () => {
    it("should return reviews for the patient", async () => {
      const reviews = [
        {
          id: "rev-1",
          rating: 5,
          doctor: { user: { id: "doc-1", name: "Dr. Smith", image: null } },
        },
      ]
      prisma.orm.public.Review.all.mockResolvedValue(reviews)

      const result = await service.getPatientReviews("patient-1")

      expect(result).toEqual(reviews)
      expect(queryWhere(prisma.orm.public.Review.all)).toEqual({
        patientId: "patient-1",
      })
      expect(queryInclude(prisma.orm.public.Review.all)).toEqual({
        doctor: {
          include: {
            user: { select: ["id", "name", "image"] },
          },
        },
      })
      expect(queryOrderBy(prisma.orm.public.Review.all)).toEqual({
        createdAt: "desc",
      })
    })
  })

  describe("hasReviewed", () => {
    it("should return false when no review exists", async () => {
      prisma.orm.public.Review.first.mockResolvedValue(null)

      const result = await service.hasReviewed("patient-1", "apt-1")

      expect(result).toEqual({ hasReviewed: false, review: null })
      expect(queryWhere(prisma.orm.public.Review.first)).toEqual({
        patientId: "patient-1",
        appointmentId: "apt-1",
      })
    })

    it("should return true with review when one exists", async () => {
      const review = { id: "rev-1", rating: 5 }
      prisma.orm.public.Review.first.mockResolvedValue(review)

      const result = await service.hasReviewed("patient-1", "apt-1")

      expect(result.hasReviewed).toBe(true)
      expect(result.review).toEqual(review)
    })
  })
})
