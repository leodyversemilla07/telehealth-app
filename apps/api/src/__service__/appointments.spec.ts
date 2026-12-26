import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import { createPrisma8Mock, type Prisma8Mock } from "@test/mocks/prisma8"
import {
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import { AppointmentsService } from "../appointments/appointments.service"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { EmailService } from "../common/services/email.service"
import { NotificationsService } from "../notifications/notifications.service"
import { PaymentsService } from "../payments/payments.service"
import { PrismaService } from "../prisma/prisma.service"
import { RedisService } from "../redis/redis.service"

describe("AppointmentsService (service-level, mocked Prisma)", () => {
  let service: AppointmentsService
  let prisma: Prisma8Mock

  beforeEach(async () => {
    prisma = createPrisma8Mock()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AppointmentsService,
        {
          provide: PrismaService,
          useValue: prisma as unknown as PrismaService,
        },
        {
          provide: NotificationsService,
          useValue: { createNotification: jest.fn() },
        },
        {
          provide: AuditLogsService,
          useValue: { createLog: jest.fn() },
        },
        {
          provide: PaymentsService,
          useValue: { cancelPendingPayments: jest.fn().mockResolvedValue(0) },
        },
        {
          provide: EmailService,
          useValue: { sendAppointmentReminder: jest.fn() },
        },
        {
          provide: RedisService,
          useValue: {
            tryAcquireLock: jest.fn().mockResolvedValue("lock-token"),
            releaseLock: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile()

    service = module.get(AppointmentsService)
  })

  describe("create()", () => {
    it("should throw NotFoundException if patient profile is missing", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue(null)

      await expect(
        service.create("patient-1", {
          doctorId: "doc-1",
          scheduleId: "sched-1",
          startTime: "2026-07-03T10:00:00.000Z",
          endTime: "2026-07-03T10:30:00.000Z",
          consultationDataSharingConsent: {
            granted: true,
            version: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
          },
          remoteConsultationConsent: {
            granted: true,
            version: REMOTE_CONSULTATION_NOTICE_VERSION,
          },
        }),
      ).rejects.toThrow(NotFoundException)
    })

    it("should throw NotFoundException if doctor not found", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({ userId: "p1" })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)

      await expect(
        service.create("patient-1", {
          doctorId: "doc-1",
          scheduleId: "sched-1",
          startTime: "2099-07-03T10:00:00.000Z",
          endTime: "2099-07-03T10:30:00.000Z",
          consultationDataSharingConsent: {
            granted: true,
            version: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
          },
          remoteConsultationConsent: {
            granted: true,
            version: REMOTE_CONSULTATION_NOTICE_VERSION,
          },
        }),
      ).rejects.toThrow(NotFoundException)
    })

    it("should throw ForbiddenException if doctor is not approved", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({ userId: "p1" })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: "doc-1",
        isApproved: false,
        prcLicenseExpiry: new Date("2100-01-01T00:00:00.000Z"),
        user: { role: "DOCTOR", banned: false, banExpires: null },
      })

      await expect(
        service.create("patient-1", {
          doctorId: "doc-1",
          scheduleId: "sched-1",
          startTime: "2099-07-03T10:00:00.000Z",
          endTime: "2099-07-03T10:30:00.000Z",
          consultationDataSharingConsent: {
            granted: true,
            version: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
          },
          remoteConsultationConsent: {
            granted: true,
            version: REMOTE_CONSULTATION_NOTICE_VERSION,
          },
        }),
      ).rejects.toThrow(ForbiddenException)
    })

    it("should throw ConflictException for overlapping appointment", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({ userId: "p1" })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: "doc-1",
        isApproved: true,
        prcLicenseExpiry: new Date("2100-01-01T00:00:00.000Z"),
        user: { role: "DOCTOR", banned: false, banExpires: null },
      })
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue({
        id: "sched-1",
        doctorId: "doc-1",
        monday: '["09:00-17:00"]',
        tuesday: '["09:00-17:00"]',
        wednesday: '["09:00-17:00"]',
        thursday: '["09:00-17:00"]',
        friday: '["09:00-17:00"]',
        saturday: "[]",
        sunday: "[]",
        slotDuration: 30,
      })

      // The transaction's overlap check finds an existing appointment.
      prisma.orm.public.TimeOff.first.mockResolvedValue(null)
      prisma.orm.public.Appointment.first.mockResolvedValue({ id: "existing" })

      // Use 10:00 UTC = 18:00 PHT which IS within 09:00-17:00 window? No, 18:00 > 17:00.
      // Use 01:00 UTC = 09:00 PHT which IS within 09:00-17:00 window.
      await expect(
        service.create("patient-1", {
          doctorId: "doc-1",
          scheduleId: "sched-1",
          startTime: "2099-07-03T01:00:00.000Z",
          endTime: "2099-07-03T01:30:00.000Z",
          consultationDataSharingConsent: {
            granted: true,
            version: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
          },
          remoteConsultationConsent: {
            granted: true,
            version: REMOTE_CONSULTATION_NOTICE_VERSION,
          },
        }),
      ).rejects.toThrow(ConflictException)
    })
  })

  describe("findOne()", () => {
    it("should throw NotFoundException if appointment not found", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(
        service.findOne("apt-1", "user-1", "PATIENT"),
      ).rejects.toThrow(NotFoundException)
    })

    it("should throw ForbiddenException if patient is not the owner", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        patientId: "other-patient",
        doctorId: "doc-1",
        status: "BOOKED",
      })

      await expect(
        service.findOne("apt-1", "user-1", "PATIENT"),
      ).rejects.toThrow(ForbiddenException)
    })

    it("should allow admin to view any appointment", async () => {
      const apt = {
        id: "apt-1",
        patientId: "patient-1",
        doctorId: "doc-1",
        status: "BOOKED",
      }
      prisma.orm.public.Appointment.first.mockResolvedValue(apt)

      const result = await service.findOne("apt-1", "admin-1", "ADMIN")
      expect(result).toEqual(apt)
    })
  })

  describe("updateStatus()", () => {
    it("should reject invalid state transitions", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        status: "COMPLETED",
      })

      await expect(
        service.updateStatus("apt-1", "CONFIRMED", "doctor-1", "DOCTOR"),
      ).rejects.toThrow(ForbiddenException)
    })
  })

  describe("cancel()", () => {
    it("should reject cancellation of completed appointments", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "apt-1",
        status: "COMPLETED",
        patientId: "patient-1",
      })

      await expect(
        service.cancel("apt-1", "patient-1", "PATIENT"),
      ).rejects.toThrow(ConflictException)
    })
  })
})
