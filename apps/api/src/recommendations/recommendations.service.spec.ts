import { ServiceUnavailableException } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import { LlmService } from "../ai/llm.service"
import { ConsentService } from "../consent/consent.service"
import { PrismaService } from "../prisma/prisma.service"
import { RecommendationsService } from "./recommendations.service"

type MockPrisma = {
  doctorProfile: {
    findMany: jest.Mock
  }
}

function buildPrismaMock(): MockPrisma {
  return {
    doctorProfile: { findMany: jest.fn() },
  }
}

describe("RecommendationsService", () => {
  let service: RecommendationsService
  let prisma: MockPrisma
  let consent: { hasConsented: jest.Mock }
  let llm: {
    completeJson: jest.Mock
    isConfigured: boolean
  }

  beforeEach(async () => {
    prisma = buildPrismaMock()
    consent = { hasConsented: jest.fn().mockResolvedValue(true) }
    llm = { completeJson: jest.fn(), isConfigured: true }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RecommendationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConsentService, useValue: consent },
        { provide: LlmService, useValue: llm },
      ],
    }).compile()

    service = module.get<RecommendationsService>(RecommendationsService)
  })

  describe("getRecommendation", () => {
    it("requires data-sharing consent before calling the model provider", async () => {
      consent.hasConsented.mockResolvedValue(false)

      await expect(
        service.getRecommendation("pat-1", "chest pain"),
      ).rejects.toThrow("Data-sharing consent is required")
      expect(llm.completeJson).not.toHaveBeenCalled()
    })

    it("should return matching approved doctors for mapped specialties", async () => {
      llm.completeJson.mockResolvedValue(["Cardiology", "Internal Medicine"])
      const doctors = [
        { id: "d1", pricePerVisit: 500, user: { name: "Dr. A" } },
      ]
      prisma.doctorProfile.findMany.mockResolvedValue(doctors)

      const result = await service.getRecommendation("pat-1", "chest pain")

      expect(result).toEqual({
        specialties: ["Cardiology", "Internal Medicine"],
        doctors,
      })
      expect(prisma.doctorProfile.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            isApproved: true,
            specialty: { in: ["Cardiology", "Internal Medicine"] },
          }),
        }),
      )
    })

    it("asks the model provider for a list of known specialties", async () => {
      llm.completeJson.mockResolvedValue(["Dermatology"])
      prisma.doctorProfile.findMany.mockResolvedValue([])

      await service.getRecommendation("pat-1", "rash")

      expect(llm.completeJson).toHaveBeenCalledWith(
        expect.objectContaining({
          user: "rash",
          schema: expect.anything(),
        }),
      )
    })

    it("should throw ServiceUnavailable when no provider is configured", async () => {
      llm.isConfigured = false

      await expect(service.getRecommendation("pat-1", "pain")).rejects.toThrow(
        ServiceUnavailableException,
      )
      expect(llm.completeJson).not.toHaveBeenCalled()
    })

    it("should propagate a provider outage", async () => {
      llm.completeJson.mockRejectedValue(
        new ServiceUnavailableException("The AI service is unavailable"),
      )

      await expect(service.getRecommendation("pat-1", "pain")).rejects.toThrow(
        ServiceUnavailableException,
      )
    })

    it("does not look for doctors when the model found no specialty", async () => {
      llm.completeJson.mockResolvedValue([])

      const result = await service.getRecommendation("pat-1", "pain")

      expect(result.specialties).toEqual([])
      expect(result.doctors).toEqual([])
      expect(prisma.doctorProfile.findMany).not.toHaveBeenCalled()
    })
  })

  describe("checkSymptoms", () => {
    it("should return parsed analysis plus matching doctors", async () => {
      llm.completeJson.mockResolvedValue({
        possibleConditions: [{ name: "Common Cold", likelihood: "high" }],
        severity: "low",
        recommendedAction: "Rest",
        specialties: ["General Practice"],
      })
      const doctors = [{ id: "d1", pricePerVisit: 500 }]
      prisma.doctorProfile.findMany.mockResolvedValue(doctors)

      const result = await service.checkSymptoms("pat-1", "runny nose")

      expect(result).toEqual(
        expect.objectContaining({
          severity: "low",
          specialties: ["General Practice"],
          doctors,
        }),
      )
      expect(result.disclaimer).toContain("not a diagnosis")
    })

    it("should throw ServiceUnavailable when no provider is configured", async () => {
      llm.isConfigured = false

      await expect(service.checkSymptoms("pat-1", "cough")).rejects.toThrow(
        ServiceUnavailableException,
      )
    })

    it("requires data-sharing consent before calling the model provider", async () => {
      consent.hasConsented.mockResolvedValue(false)

      await expect(service.checkSymptoms("pat-1", "cough")).rejects.toThrow(
        "Data-sharing consent is required",
      )
      expect(llm.completeJson).not.toHaveBeenCalled()
    })
  })
})
