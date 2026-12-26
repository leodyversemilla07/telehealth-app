import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryOrderBy,
  queryWhere,
} from "@test/mocks/prisma8"
import { PrismaService } from "../prisma/prisma.service"
import { ConsentService } from "./consent.service"

describe("ConsentService", () => {
  let service: ConsentService
  let prisma: Prisma8Mock

  beforeEach(async () => {
    const mock = createPrisma8Mock()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConsentService,
        { provide: PrismaService, useValue: mock as unknown as PrismaService },
      ],
    }).compile()

    service = module.get<ConsentService>(ConsentService)
    prisma = module.get<PrismaService>(PrismaService) as unknown as Prisma8Mock
  })

  describe("recordConsent", () => {
    it("should create a consent log entry", async () => {
      prisma.orm.public.ConsentLog.create.mockResolvedValue({
        id: "cl-1",
        userId: "u1",
        consentType: "privacy_policy",
        granted: true,
        ipAddress: "192.168.1.1",
      })

      const result = await service.recordConsent(
        "u1",
        "privacy_policy",
        true,
        "192.168.1.1",
      )

      expect(result).toEqual(expect.objectContaining({ id: "cl-1" }))
      expect(prisma.orm.public.ConsentLog.create).toHaveBeenCalledWith({
        userId: "u1",
        consentType: "privacy_policy",
        granted: true,
        ipAddress: "192.168.1.1",
      })
    })

    it("should handle null ipAddress", async () => {
      prisma.orm.public.ConsentLog.create.mockResolvedValue({ id: "cl-2" })

      await service.recordConsent("u1", "data_sharing", false, null)

      expect(prisma.orm.public.ConsentLog.create).toHaveBeenCalledWith({
        userId: "u1",
        consentType: "data_sharing",
        granted: false,
        ipAddress: null,
      })
    })
  })

  describe("hasConsented", () => {
    it("should return false when no consent record exists", async () => {
      prisma.orm.public.ConsentLog.first.mockResolvedValue(null)
      prisma.orm.public.User.first.mockResolvedValue(null)

      const result = await service.hasConsented("u1", "privacy_policy")

      expect(result).toBe(false)
    })

    it("should use the atomic signup acceptance when no log exists", async () => {
      const acceptedAt = new Date("2026-08-14T12:00:00.000Z")
      prisma.orm.public.ConsentLog.first.mockResolvedValue(null)
      prisma.orm.public.User.first.mockResolvedValue({
        privacyPolicyAcceptedAt: acceptedAt,
      })

      const result = await service.hasConsented("u1", "privacy_policy")

      expect(result).toBe(true)
    })

    it("should return false when latest consent was denied", async () => {
      prisma.orm.public.ConsentLog.first.mockResolvedValue({
        granted: false,
      })

      const result = await service.hasConsented("u1", "data_sharing")

      expect(result).toBe(false)
    })

    it("should return true when latest consent was granted", async () => {
      prisma.orm.public.ConsentLog.first.mockResolvedValue({
        granted: true,
      })

      const result = await service.hasConsented("u1", "marketing")

      expect(result).toBe(true)
    })
  })

  describe("exportHistory", () => {
    it("exports the consent history as JSON", async () => {
      prisma.orm.public.ConsentLog.all.mockResolvedValue([
        {
          id: "cl-1",
          userId: "u1",
          consentType: "consultation_data_sharing",
          granted: true,
          appointmentId: "appt-1",
          policyVersion: "1.0",
          ipAddress: "1.2.3.4",
          createdAt: new Date("2026-11-29T10:00:00.000Z"),
        },
      ])
      prisma.orm.public.User.first.mockResolvedValue(null)

      const result = await service.exportHistory("u1", "json")

      expect(result.mimeType).toContain("application/json")
      expect(result.recordCount).toBe(1)
      const parsed = JSON.parse(result.content)
      expect(parsed.records).toHaveLength(1)
      expect(parsed.records[0]).toEqual(
        expect.objectContaining({
          consentType: "consultation_data_sharing",
          scope: "appointment",
          appointmentId: "appt-1",
          noticeVersion: "1.0",
        }),
      )
    })

    it("exports the consent history as CSV", async () => {
      prisma.orm.public.ConsentLog.all.mockResolvedValue([
        {
          id: "cl-1",
          userId: "u1",
          consentType: "data_sharing",
          granted: false,
          appointmentId: null,
          policyVersion: null,
          ipAddress: null,
          createdAt: new Date("2026-11-29T10:00:00.000Z"),
        },
      ])
      prisma.orm.public.User.first.mockResolvedValue(null)

      const result = await service.exportHistory("u1", "csv")

      expect(result.mimeType).toContain("text/csv")
      const [header, row] = result.content.split("\n")
      expect(header).toContain("consentType")
      expect(header).toContain("noticeVersion")
      expect(row).toContain("data_sharing")
      expect(row).toContain("account")
    })

    it("escapes CSV cells that contain separators", async () => {
      prisma.orm.public.ConsentLog.all.mockResolvedValue([
        {
          id: "cl-1",
          userId: "u1",
          consentType: "marketing",
          granted: true,
          appointmentId: null,
          policyVersion: null,
          ipAddress: null,
          createdAt: new Date("2026-11-29T10:00:00.000Z"),
        },
      ])
      prisma.orm.public.User.first.mockResolvedValue(null)

      const result = await service.exportHistory("u1", "csv")
      expect(result.content).toContain("marketing")
    })
  })

  describe("getUserConsents", () => {
    it("should return all consent logs sorted desc", async () => {
      const logs = [
        { id: "cl-2", consentType: "privacy_policy", granted: true },
        { id: "cl-1", consentType: "data_sharing", granted: false },
      ]
      prisma.orm.public.ConsentLog.all.mockResolvedValue(logs)
      prisma.orm.public.User.first.mockResolvedValue(null)

      const result = await service.getUserConsents("u1")

      expect(result).toEqual(logs)
      expect(queryWhere(prisma.orm.public.ConsentLog.all)).toEqual({
        userId: "u1",
      })
      expect(queryOrderBy(prisma.orm.public.ConsentLog.all)).toEqual({
        createdAt: "desc",
      })
    })

    it("should expose signup acceptance when no privacy log exists", async () => {
      const acceptedAt = new Date("2026-08-14T12:00:00.000Z")
      prisma.orm.public.ConsentLog.all.mockResolvedValue([])
      prisma.orm.public.User.first.mockResolvedValue({
        privacyPolicyAcceptedAt: acceptedAt,
        privacyPolicyVersion: "1.0",
      })

      const result = await service.getUserConsents("u1")

      expect(result).toEqual([
        {
          id: "signup-privacy-u1",
          userId: "u1",
          consentType: "privacy_policy",
          granted: true,
          appointmentId: null,
          policyVersion: "1.0",
          ipAddress: null,
          createdAt: acceptedAt,
        },
      ])
    })
  })
})
