import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import { createPrisma8Mock, type Prisma8Mock } from "@test/mocks/prisma8"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { PrismaService } from "../prisma/prisma.service"
import { RecordsService } from "../records/records.service"

describe("RecordsService (service-level, mocked Prisma)", () => {
  let service: RecordsService
  let prisma: Prisma8Mock

  beforeEach(async () => {
    prisma = createPrisma8Mock()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RecordsService,
        {
          provide: PrismaService,
          useValue: prisma as unknown as PrismaService,
        },
        {
          provide: AuditLogsService,
          useValue: { createLog: jest.fn() },
        },
      ],
    }).compile()

    service = module.get(RecordsService)
  })

  describe("createConsultation()", () => {
    it("should throw NotFoundException if doctor profile not found", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)

      await expect(
        service.createConsultation("doctor-user-1", {
          appointmentId: "apt-1",
        }),
      ).rejects.toThrow(NotFoundException)
    })

    it("should throw NotFoundException if appointment not found", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(
        service.createConsultation("doctor-user-1", {
          appointmentId: "apt-1",
        }),
      ).rejects.toThrow(NotFoundException)
    })

    it("should throw ForbiddenException if doctor is not assigned to appointment", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        doctorId: "doc-other",
        status: "COMPLETED",
      })

      await expect(
        service.createConsultation("doctor-user-1", {
          appointmentId: "apt-1",
        }),
      ).rejects.toThrow(ForbiddenException)
    })

    it("should throw ConflictException if appointment is not completed", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        doctorId: "doc-1",
        status: "CONFIRMED",
      })

      await expect(
        service.createConsultation("doctor-user-1", {
          appointmentId: "apt-1",
        }),
      ).rejects.toThrow(ConflictException)
    })

    it("should throw ConflictException if consultation already exists", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        doctorId: "doc-1",
        status: "COMPLETED",
        reason: "Headache",
        symptoms: "Persistent headache for 3 days",
        notes: null,
      })
      prisma.orm.public.Consultation.first.mockResolvedValue({
        id: "existing",
      })

      await expect(
        service.createConsultation("doctor-user-1", {
          appointmentId: "apt-1",
          doctorNotes: "Follow up needed",
        }),
      ).rejects.toThrow(ConflictException)
    })

    it("should create consultation successfully", async () => {
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        doctorId: "doc-1",
        status: "COMPLETED",
        reason: "Headache",
        symptoms: "Persistent headache",
        notes: null,
      })
      prisma.orm.public.Consultation.first.mockResolvedValue(null)

      const mockConsultation = {
        id: "consult-1",
        appointmentId: "apt-1",
        doctorNotes: "Follow up needed",
        prescriptions: [],
      }
      prisma.orm.public.Consultation.create.mockResolvedValue(mockConsultation)

      const result = await service.createConsultation("doctor-user-1", {
        appointmentId: "apt-1",
        doctorNotes: "Follow up needed",
      })

      expect(result.id).toBe("consult-1")
    })
  })
})
