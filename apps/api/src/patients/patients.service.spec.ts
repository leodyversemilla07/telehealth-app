import { NotFoundException } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryInclude,
  queryWhere,
} from "@test/mocks/prisma8"
import { PrismaService } from "../prisma/prisma.service"
import { PatientsService } from "./patients.service"

describe("PatientsService", () => {
  let service: PatientsService
  let prisma: Prisma8Mock

  beforeEach(async () => {
    prisma = createPrisma8Mock()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PatientsService,
        {
          provide: PrismaService,
          useValue: prisma as unknown as PrismaService,
        },
      ],
    }).compile()

    service = module.get<PatientsService>(PatientsService)
  })

  describe("getOrCreateProfile", () => {
    it("should return existing profile when found", async () => {
      const profile = { id: "p1", userId: "u1" }
      prisma.orm.public.PatientProfile.upsert.mockResolvedValue(profile)

      const result = await service.getOrCreateProfile("u1")

      expect(result).toEqual(profile)
      expect(prisma.orm.public.PatientProfile.upsert).toHaveBeenCalledWith({
        create: { userId: "u1" },
        update: {},
        conflictOn: ["userId"],
      })
    })

    it("should create a new profile when none exists", async () => {
      const newProfile = { id: "p-new", userId: "u1" }
      prisma.orm.public.PatientProfile.upsert.mockResolvedValue(newProfile)

      const result = await service.getOrCreateProfile("u1")

      expect(result).toEqual(expect.objectContaining({ id: "p-new" }))
    })
  })

  describe("updateProfile", () => {
    it("should update profile fields", async () => {
      prisma.orm.public.PatientProfile.upsert.mockResolvedValue({
        id: "p1",
        userId: "u1",
      })
      prisma.orm.public.PatientProfile.updateFirst.mockResolvedValue({
        id: "p1",
        weight: 70,
        height: 175,
      })

      const result = await service.updateProfile("u1", {
        weight: 70,
        height: 175,
      })

      expect(result).toEqual(expect.objectContaining({ id: "p1" }))
      expect(prisma.orm.public.PatientProfile.upsert).toHaveBeenCalledTimes(1)
      expect(queryWhere(prisma.orm.public.PatientProfile.updateFirst)).toEqual({
        userId: "u1",
      })
      expect(prisma.orm.public.PatientProfile.updateFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          weight: 70,
          height: 175,
        }),
      )
    })
  })

  describe("findByUserId", () => {
    it("should throw when profile is not found", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue(null)

      await expect(service.findByUserId("missing")).rejects.toThrow(
        NotFoundException,
      )

      expect(queryWhere(prisma.orm.public.PatientProfile.first)).toEqual({
        userId: "missing",
      })
    })

    it("should return profile with user info", async () => {
      const profile = {
        id: "p1",
        userId: "u1",
        dob: null,
        user: { id: "u1", name: "John", email: "john@test.com", image: null },
      }
      prisma.orm.public.PatientProfile.first.mockResolvedValue(profile)

      const result = await service.findByUserId("u1")

      expect(result).toEqual(profile)
      expect(result.user.name).toBe("John")
      expect(queryWhere(prisma.orm.public.PatientProfile.first)).toEqual({
        userId: "u1",
      })
      expect(queryInclude(prisma.orm.public.PatientProfile.first)).toEqual({
        user: {
          select: [
            "id",
            "name",
            "firstName",
            "middleName",
            "lastName",
            "email",
            "image",
          ],
        },
      })
    })
  })
})
