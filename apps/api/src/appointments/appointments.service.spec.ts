import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common"
import { Test, TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryInclude,
  queryLimit,
  queryOffset,
  queryOrderBy,
  queryWhere,
  SqlQueryError,
} from "@test/mocks/prisma8"
import {
  CONSULTATION_DATA_SHARING_CONSENT_TYPE,
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_CONSENT_TYPE,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import type { Mock } from "vitest"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { EmailService } from "../common/services/email.service"
import { NotificationsService } from "../notifications/notifications.service"
import { PaymentsService } from "../payments/payments.service"
import { PrismaService } from "../prisma/prisma.service"
import { RedisService } from "../redis/redis.service"
import { AppointmentsService } from "./appointments.service"

describe("AppointmentsService", () => {
  let service: AppointmentsService
  let prisma: Prisma8Mock
  let notifications: { createNotification: Mock }
  let auditLogs: { createLog: Mock }
  let payments: { cancelPendingPayments: Mock }
  let email: { sendAppointmentReminder: Mock; sendMail: Mock }

  beforeEach(async () => {
    const prismaMock = createPrisma8Mock()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AppointmentsService,
        {
          provide: PrismaService,
          useValue: prismaMock as unknown as PrismaService,
        },
        {
          provide: NotificationsService,
          useValue: {
            createNotification: vi.fn(),
          },
        },
        {
          provide: AuditLogsService,
          useValue: { createLog: vi.fn() },
        },
        {
          provide: PaymentsService,
          useValue: { cancelPendingPayments: vi.fn().mockResolvedValue(0) },
        },
        {
          provide: EmailService,
          useValue: {
            sendAppointmentReminder: vi.fn().mockResolvedValue(undefined),
            sendMail: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: RedisService,
          useValue: {
            tryAcquireLock: vi.fn().mockResolvedValue("lock-token"),
            releaseLock: vi.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile()

    service = module.get<AppointmentsService>(AppointmentsService)
    prisma = module.get<PrismaService>(PrismaService) as unknown as Prisma8Mock
    notifications = module.get(NotificationsService) as {
      createNotification: Mock
    }
    auditLogs = module.get(AuditLogsService) as { createLog: Mock }
    payments = module.get(PaymentsService) as {
      cancelPendingPayments: Mock
    }
    email = module.get(EmailService) as {
      sendAppointmentReminder: Mock
      sendMail: Mock
    }
  })

  // ─── Create (Book) Appointment ────────────────────────────────────────

  describe("create", () => {
    const userId = "patient-user-456"
    const dto = {
      doctorId: "doctor-123",
      scheduleId: "sched-1",
      startTime: "2099-05-30T01:00:00.000Z",
      endTime: "2099-05-30T01:30:00.000Z",
      type: "VIDEO" as const,
      reason: "Headache",
      consultationDataSharingConsent: {
        granted: true,
        version: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
      },
      remoteConsultationConsent: {
        granted: true,
        version: REMOTE_CONSULTATION_NOTICE_VERSION,
      },
    }

    it("rejects booking without explicit consultation data-sharing consent", async () => {
      await expect(
        service.create(userId, {
          ...dto,
          consultationDataSharingConsent: undefined,
        }),
      ).rejects.toMatchObject({
        status: 403,
        response: { code: "PRIVACY_CONSENT_REQUIRED" },
      })
      expect(prisma.orm.public.PatientProfile.first).not.toHaveBeenCalled()
    })

    it("rejects denied consultation data-sharing consent", async () => {
      await expect(
        service.create(userId, {
          ...dto,
          consultationDataSharingConsent: {
            granted: false,
            version: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
          },
        }),
      ).rejects.toMatchObject({
        status: 403,
        response: { code: "PRIVACY_CONSENT_REQUIRED" },
      })
    })

    it("rejects consent accepted against an outdated notice version", async () => {
      await expect(
        service.create(userId, {
          ...dto,
          consultationDataSharingConsent: {
            granted: true,
            version: "0.9",
          },
        }),
      ).rejects.toMatchObject({
        status: 403,
        response: { code: "PRIVACY_CONSENT_REQUIRED" },
      })
    })

    it("rejects booking without consent to the remote consultation", async () => {
      await expect(
        service.create(userId, {
          ...dto,
          remoteConsultationConsent: undefined,
        }),
      ).rejects.toMatchObject({
        status: 403,
        response: { code: "REMOTE_CONSENT_REQUIRED" },
      })
      expect(prisma.orm.public.PatientProfile.first).not.toHaveBeenCalled()
    })

    it("rejects remote consent accepted against an outdated notice version", async () => {
      await expect(
        service.create(userId, {
          ...dto,
          remoteConsultationConsent: {
            granted: true,
            version: "0.9",
          },
        }),
      ).rejects.toMatchObject({
        status: 403,
        response: { code: "REMOTE_CONSENT_REQUIRED" },
      })
    })

    it("should throw NotFoundException if patient profile not found", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue(null)

      await expect(service.create(userId, dto)).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should reject appointments in the past", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({
        id: "pat-1",
        userId,
      })

      await expect(
        service.create(userId, {
          ...dto,
          startTime: "2020-05-30T01:00:00.000Z",
          endTime: "2020-05-30T01:30:00.000Z",
        }),
      ).rejects.toThrow(BadRequestException)
      expect(prisma.orm.public.DoctorProfile.first).not.toHaveBeenCalled()
    })

    it("should throw NotFoundException if doctor does not exist", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({
        id: "pat-1",
        userId,
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)

      await expect(service.create(userId, dto)).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should throw ForbiddenException if doctor is not approved", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({
        id: "pat-1",
        userId,
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: dto.doctorId,
        isApproved: false,
        prcLicenseExpiry: new Date("2100-01-01T00:00:00.000Z"),
        user: { role: "DOCTOR", banned: false, banExpires: null },
      })

      await expect(service.create(userId, dto)).rejects.toThrow(
        ForbiddenException,
      )
    })

    it("should reject an expired doctor license", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({
        id: "pat-1",
        userId,
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: dto.doctorId,
        isApproved: true,
        prcLicenseExpiry: new Date("2020-01-01T00:00:00.000Z"),
        user: { role: "DOCTOR", banned: false, banExpires: null },
      })

      await expect(service.create(userId, dto)).rejects.toThrow(
        ForbiddenException,
      )
    })

    it("should reject an actively banned doctor account", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({
        id: "pat-1",
        userId,
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: dto.doctorId,
        isApproved: true,
        prcLicenseExpiry: new Date("2100-01-01T00:00:00.000Z"),
        user: { role: "DOCTOR", banned: true, banExpires: null },
      })

      await expect(service.create(userId, dto)).rejects.toThrow(
        ForbiddenException,
      )
    })

    it("should throw NotFoundException if schedule not found for doctor", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({
        id: "pat-1",
        userId,
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: dto.doctorId,
        isApproved: true,
        prcLicenseExpiry: new Date("2100-01-01T00:00:00.000Z"),
        user: { role: "DOCTOR", banned: false, banExpires: null },
      })
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue(null)

      await expect(service.create(userId, dto)).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should throw ConflictException if slot is already booked", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({
        id: "pat-1",
        userId,
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: dto.doctorId,
        isApproved: true,
        prcLicenseExpiry: new Date("2100-01-01T00:00:00.000Z"),
        user: { role: "DOCTOR", banned: false, banExpires: null },
      })
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue({
        id: dto.scheduleId,
        doctorId: dto.doctorId,
        slotDuration: 30,
        saturday: '["09:00-17:00"]',
      })
      prisma.orm.public.TimeOff.first.mockResolvedValue(null)
      prisma.orm.public.Appointment.first.mockResolvedValue({
        id: "existing-apt",
        startTime: new Date(dto.startTime),
        endTime: new Date(dto.endTime),
      })

      await expect(service.create(userId, dto)).rejects.toThrow(
        ConflictException,
      )
    })

    it("should translate Prisma adapter exclusion errors", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({
        id: "pat-1",
        userId,
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: dto.doctorId,
        isApproved: true,
        prcLicenseExpiry: new Date("2100-01-01T00:00:00.000Z"),
        user: { role: "DOCTOR", banned: false, banExpires: null },
      })
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue({
        id: dto.scheduleId,
        doctorId: dto.doctorId,
        slotDuration: 30,
        saturday: '["09:00-17:00"]',
      })
      prisma.transaction.mockRejectedValue(
        new SqlQueryError(
          'Constraint violation: "appointments_doctor_active_time_excl"',
          {
            sqlState: "23P01",
            constraint: "appointments_doctor_active_time_excl",
          },
        ),
      )

      await expect(service.create(userId, dto)).rejects.toMatchObject({
        status: 409,
        response: {
          code: "SLOT_UNAVAILABLE",
          message: "This time slot is already booked",
        },
      })
    })

    it("should create appointment when all checks pass", async () => {
      const createdApt = {
        id: "apt-new",
        doctorId: dto.doctorId,
        patientId: userId,
        status: "BOOKED",
        type: "VIDEO",
        startTime: new Date(dto.startTime),
        patient: { id: userId, name: "Patient" },
        doctor: {
          id: dto.doctorId,
          user: { id: "doctor-user-1", name: "Doctor" },
        },
      }

      prisma.orm.public.PatientProfile.first.mockResolvedValue({
        id: "pat-1",
        userId,
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: dto.doctorId,
        isApproved: true,
        prcLicenseExpiry: new Date("2100-01-01T00:00:00.000Z"),
        user: { role: "DOCTOR", banned: false, banExpires: null },
      })
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue({
        id: dto.scheduleId,
        doctorId: dto.doctorId,
        slotDuration: 30,
        saturday: '["09:00-17:00"]',
      })
      prisma.orm.public.TimeOff.first.mockResolvedValue(null)
      prisma.orm.public.Appointment.first.mockResolvedValue(null)
      prisma.orm.public.Appointment.create.mockResolvedValue(createdApt)
      prisma.orm.public.ConsentLog.create.mockResolvedValue({ id: "consent-1" })

      const result = await service.create(userId, dto, "203.0.113.10")
      expect(result).toEqual(createdApt)
      expect(prisma.orm.public.Appointment.create).toHaveBeenCalledWith({
        patientId: userId,
        doctorId: dto.doctorId,
        scheduleId: dto.scheduleId,
        startTime: new Date(dto.startTime),
        endTime: new Date(dto.endTime),
        reason: dto.reason,
        symptoms: null,
        type: "VIDEO",
      })
      expect(queryInclude(prisma.orm.public.Appointment.create)).toEqual({
        patient: { select: ["id", "name", "email", "image"] },
        doctor: {
          select: ["id", "specialty", "pricePerVisit", "clinicAddress"],
          include: { user: { select: ["id", "name", "email", "image"] } },
        },
      })
      expect(prisma.orm.public.ConsentLog.create).toHaveBeenCalledWith({
        userId,
        consentType: CONSULTATION_DATA_SHARING_CONSENT_TYPE,
        granted: true,
        appointmentId: createdApt.id,
        policyVersion: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
        ipAddress: "203.0.113.10",
      })
      // The remote-consultation acknowledgement is a separate decision and
      // gets its own consent record.
      expect(prisma.orm.public.ConsentLog.create).toHaveBeenCalledWith({
        userId,
        consentType: REMOTE_CONSULTATION_CONSENT_TYPE,
        granted: true,
        appointmentId: createdApt.id,
        policyVersion: REMOTE_CONSULTATION_NOTICE_VERSION,
        ipAddress: "203.0.113.10",
      })
      expect(prisma.orm.public.ConsentLog.create).toHaveBeenCalledTimes(2)
      expect(auditLogs.createLog).toHaveBeenCalledWith(
        userId,
        "Granted consultation data sharing consent",
        createdApt.id,
        expect.stringContaining(CONSULTATION_DATA_SHARING_NOTICE_VERSION),
      )
    })

    it("does not complete the booking when the consent record cannot be persisted", async () => {
      prisma.orm.public.PatientProfile.first.mockResolvedValue({
        id: "pat-1",
        userId,
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: dto.doctorId,
        isApproved: true,
        prcLicenseExpiry: new Date("2100-01-01T00:00:00.000Z"),
        user: { role: "DOCTOR", banned: false, banExpires: null },
      })
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue({
        id: dto.scheduleId,
        doctorId: dto.doctorId,
        slotDuration: 30,
        saturday: '["09:00-17:00"]',
      })
      prisma.orm.public.TimeOff.first.mockResolvedValue(null)
      prisma.orm.public.Appointment.first.mockResolvedValue(null)
      prisma.orm.public.Appointment.create.mockResolvedValue({
        id: "apt-new",
        doctorId: dto.doctorId,
        patientId: userId,
        status: "BOOKED",
        type: "VIDEO",
        startTime: new Date(dto.startTime),
        patient: { id: userId, name: "Patient" },
        doctor: {
          id: dto.doctorId,
          user: { id: "doctor-user-1", name: "Doctor" },
        },
      })
      prisma.orm.public.ConsentLog.create.mockRejectedValue(
        new Error("consent storage unavailable"),
      )

      await expect(service.create(userId, dto)).rejects.toThrow(
        "consent storage unavailable",
      )
    })
  })

  // ─── FindOne ──────────────────────────────────────────────────────────

  describe("findOne", () => {
    it("should throw NotFoundException for missing appointment", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(
        service.findOne("missing-id", "user-1", "PATIENT"),
      ).rejects.toThrow(NotFoundException)
    })

    it("should return appointment when patient is the owner", async () => {
      const apt = {
        id: "apt-1",
        doctorId: "doc-1",
        patientId: "user-1",
        status: "BOOKED",
      }
      prisma.orm.public.Appointment.first.mockResolvedValue(apt)

      const result = await service.findOne("apt-1", "user-1", "PATIENT")
      expect(result).toEqual(apt)
    })

    it("should return appointment for admin regardless of ownership", async () => {
      const apt = {
        id: "apt-1",
        doctorId: "doc-1",
        patientId: "other-user",
        status: "BOOKED",
      }
      prisma.orm.public.Appointment.first.mockResolvedValue(apt)

      const result = await service.findOne("apt-1", "admin-1", "ADMIN")
      expect(result).toEqual(apt)
    })

    it("should throw ForbiddenException if patient is not the owner", async () => {
      const apt = {
        id: "apt-1",
        doctorId: "doc-1",
        patientId: "other-user",
        status: "BOOKED",
      }
      prisma.orm.public.Appointment.first.mockResolvedValue(apt)

      await expect(
        service.findOne("apt-1", "user-1", "PATIENT"),
      ).rejects.toThrow(ForbiddenException)
    })
  })

  // ─── List (findMyAppointments) ───────────────────────────────────────

  describe("findMyAppointments", () => {
    const apt = {
      id: "apt-1",
      status: "BOOKED",
      startTime: "2026-08-02T00:00:00.000Z",
    }

    it("should list all appointments with default scope", async () => {
      prisma.orm.public.Appointment.all.mockResolvedValue([apt])
      prisma.orm.public.Appointment.aggregate.mockResolvedValue({ count: 1 })

      const result = await service.findMyAppointments(
        "user-1",
        "PATIENT",
        50,
        0,
      )

      expect(queryWhere(prisma.orm.public.Appointment.all)).toEqual({
        patientId: "user-1",
      })
      expect(queryWhere(prisma.orm.public.Appointment.aggregate)).toEqual({
        patientId: "user-1",
      })
      expect(queryLimit(prisma.orm.public.Appointment.all)).toBe(50)
      expect(queryOffset(prisma.orm.public.Appointment.all)).toBe(0)
      expect(queryOrderBy(prisma.orm.public.Appointment.all)).toEqual({
        startTime: "asc",
      })
      expect(queryInclude(prisma.orm.public.Appointment.all)).toEqual({
        patient: { select: ["id", "name", "email", "image"] },
        doctor: {
          select: ["id", "specialty", "pricePerVisit", "clinicAddress"],
          include: { user: { select: ["id", "name", "email", "image"] } },
        },
      })
      expect(result).toEqual({ items: [apt], total: 1, limit: 50, offset: 0 })
    })

    it("should filter active statuses for the upcoming scope", async () => {
      prisma.orm.public.Appointment.all.mockResolvedValue([apt])
      prisma.orm.public.Appointment.aggregate.mockResolvedValue({ count: 1 })

      await service.findMyAppointments("user-1", "PATIENT", 50, 0, "upcoming")

      expect(queryWhere(prisma.orm.public.Appointment.all)).toEqual({
        patientId: "user-1",
        status: { in: ["BOOKED", "CONFIRMED", "IN_PROGRESS"] },
      })
    })

    it("should filter terminal statuses for the history scope", async () => {
      prisma.orm.public.Appointment.all.mockResolvedValue([apt])
      prisma.orm.public.Appointment.aggregate.mockResolvedValue({ count: 1 })

      await service.findMyAppointments("user-1", "PATIENT", 50, 0, "history")

      expect(queryWhere(prisma.orm.public.Appointment.all)).toEqual({
        patientId: "user-1",
        status: { in: ["COMPLETED", "CANCELLED"] },
      })
    })

    it("should scope by doctor when the caller is a doctor", async () => {
      prisma.orm.public.Appointment.all.mockResolvedValue([])
      prisma.orm.public.Appointment.aggregate.mockResolvedValue({ count: 0 })

      await service.findMyAppointments(
        "doc-user-1",
        "DOCTOR",
        50,
        0,
        "upcoming",
      )

      expect(queryWhere(prisma.orm.public.Appointment.all)).toEqual({
        doctor: { some: { userId: "doc-user-1" } },
        status: { in: ["BOOKED", "CONFIRMED", "IN_PROGRESS"] },
      })
    })
  })

  // ─── Cancel ───────────────────────────────────────────────────────────

  describe("revokeConsultationConsent", () => {
    const apt = (overrides: Partial<Record<string, unknown>> = {}) => ({
      id: "apt-1",
      doctorId: "doc-1",
      patientId: "user-1",
      status: "CONFIRMED",
      startTime: new Date(Date.now() + 72 * 3600_000),
      updatedAt: new Date(),
      patient: { id: "user-1", name: "Patient" },
      doctor: { id: "doc-1", user: { id: "doc-user-1", name: "Doctor" } },
      ...overrides,
    })

    it("throws NotFoundException when the appointment does not exist", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(
        service.revokeConsultationConsent("apt-1", "user-1"),
      ).rejects.toThrow(NotFoundException)
    })

    it("throws ForbiddenException when the appointment belongs to somebody else", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ patientId: "user-2" }),
      )

      await expect(
        service.revokeConsultationConsent("apt-1", "user-1"),
      ).rejects.toThrow(ForbiddenException)
    })

    it("refuses to revoke a completed or started appointment", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ status: "COMPLETED" }),
      )
      await expect(
        service.revokeConsultationConsent("apt-1", "user-1"),
      ).rejects.toThrow(ConflictException)

      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ status: "IN_PROGRESS" }),
      )
      await expect(
        service.revokeConsultationConsent("apt-1", "user-1"),
      ).rejects.toThrow(ConflictException)
    })

    it("refuses to revoke an appointment that already started", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ startTime: new Date(Date.now() - 60_000) }),
      )

      await expect(
        service.revokeConsultationConsent("apt-1", "user-1"),
      ).rejects.toThrow(BadRequestException)
    })

    it("records the revocation and cancels the appointment together", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        apt({ status: "CANCELLED" }),
      )
      prisma.orm.public.ConsentLog.first
        .mockResolvedValueOnce({
          policyVersion: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
        })
        .mockResolvedValueOnce({
          policyVersion: REMOTE_CONSULTATION_NOTICE_VERSION,
        })

      const result = await service.revokeConsultationConsent(
        "apt-1",
        "user-1",
        "1.2.3.4",
      )

      expect(result.status).toBe("CANCELLED")
      expect(prisma.orm.public.ConsentLog.create).toHaveBeenCalledWith({
        userId: "user-1",
        consentType: CONSULTATION_DATA_SHARING_CONSENT_TYPE,
        granted: false,
        appointmentId: "apt-1",
        policyVersion: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
        ipAddress: "1.2.3.4",
      })
      // The cancelled appointment cannot keep a live remote-consultation
      // consent either.
      expect(prisma.orm.public.ConsentLog.create).toHaveBeenCalledWith({
        userId: "user-1",
        consentType: REMOTE_CONSULTATION_CONSENT_TYPE,
        granted: false,
        appointmentId: "apt-1",
        policyVersion: REMOTE_CONSULTATION_NOTICE_VERSION,
        ipAddress: "1.2.3.4",
      })
      expect(prisma.orm.public.Appointment.updateFirst).toHaveBeenCalledWith({
        status: "CANCELLED",
      })
      expect(queryWhere(prisma.orm.public.Appointment.updateFirst)).toEqual({
        id: "apt-1",
      })
      expect(auditLogs.createLog).toHaveBeenCalledWith(
        "user-1",
        "Revoked consultation data sharing consent",
        "apt-1",
        expect.stringContaining("Appointment cancelled"),
      )
    })

    it("closes the pending payment of the cancelled appointment", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        apt({ status: "CANCELLED" }),
      )

      await service.revokeConsultationConsent("apt-1", "user-1")

      expect(payments.cancelPendingPayments).toHaveBeenCalledWith("apt-1")
    })
  })

  describe("cancel", () => {
    const originalWindow = process.env.CANCELLATION_WINDOW_HOURS

    afterEach(() => {
      if (originalWindow === undefined) {
        delete process.env.CANCELLATION_WINDOW_HOURS
      } else {
        process.env.CANCELLATION_WINDOW_HOURS = originalWindow
      }
      vi.clearAllMocks()
    })

    const apt = (overrides: Partial<Record<string, unknown>> = {}) => ({
      id: "apt-1",
      doctorId: "doc-1",
      patientId: "user-1",
      status: "BOOKED",
      startTime: new Date(Date.now() + 72 * 3600_000),
      patient: { id: "user-1", name: "Patient" },
      doctor: { id: "doc-1", user: { id: "doc-user-1", name: "Doctor" } },
      ...overrides,
    })

    it("should throw NotFoundException if appointment does not exist", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(
        service.cancel("nonexistent-apt", "user-1", "PATIENT"),
      ).rejects.toThrow(NotFoundException)
    })

    it("should throw ConflictException when appointment is completed", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ status: "COMPLETED" }),
      )
      await expect(
        service.cancel("apt-1", "user-1", "PATIENT"),
      ).rejects.toThrow(ConflictException)
    })

    it("should throw ConflictException when appointment is already cancelled", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ status: "CANCELLED" }),
      )
      await expect(
        service.cancel("apt-1", "user-1", "PATIENT"),
      ).rejects.toThrow(ConflictException)
    })

    it("should throw UnprocessableEntity within the patient cancellation window", async () => {
      process.env.CANCELLATION_WINDOW_HOURS = "1"
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ startTime: new Date(Date.now() + 30 * 60_000) }),
      )

      await expect(
        service.cancel("apt-1", "user-1", "PATIENT"),
      ).rejects.toThrow(UnprocessableEntityException)
    })

    it("should allow cancellation outside the patient window (long lead time)", async () => {
      process.env.CANCELLATION_WINDOW_HOURS = "1"
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        apt({ status: "CANCELLED" }),
      )

      const result = await service.cancel("apt-1", "user-1", "PATIENT")
      expect(result.status).toBe("CANCELLED")
      expect(prisma.orm.public.Appointment.updateFirst).toHaveBeenCalledWith({
        status: "CANCELLED",
      })
      expect(queryWhere(prisma.orm.public.Appointment.updateFirst)).toEqual({
        id: "apt-1",
      })
    })

    it("blocks patient cancellation after the appointment has started", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ startTime: new Date(Date.now() - 60_000) }),
      )

      await expect(
        service.cancel("apt-1", "user-1", "PATIENT"),
      ).rejects.toThrow(UnprocessableEntityException)
    })

    it("allows a doctor to cancel a started appointment (bypasses patient window)", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ doctorId: "doc-1", startTime: new Date(Date.now() - 60_000) }),
      )
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: "doc-1",
        userId: "doc-user-1",
      })
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        apt({ status: "CANCELLED" }),
      )

      const result = await service.cancel("apt-1", "doc-user-1", "DOCTOR")
      expect(result.status).toBe("CANCELLED")
    })

    it("should throw ForbiddenException when doctor is not the assigned doctor", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ doctorId: "doc-other" }),
      )
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: "doc-1",
        userId: "user-1",
      })

      await expect(
        service.cancel("apt-1", "doc-user-1", "DOCTOR"),
      ).rejects.toThrow(ForbiddenException)
    })

    it("should allow doctor to cancel and notify the patient", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ doctorId: "doc-1" }),
      )
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: "doc-1",
        userId: "doc-user-1",
      })
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        apt({ status: "CANCELLED" }),
      )

      const result = await service.cancel("apt-1", "doc-user-1", "DOCTOR")
      expect(result.status).toBe("CANCELLED")
      // doctor cancelled (userId !== patientId) → notify patient
      expect(prisma.orm.public.Appointment.updateFirst).toHaveBeenCalled()
    })

    it("should allow admin to cancel regardless of ownership", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        apt({ status: "CANCELLED" }),
      )

      const result = await service.cancel("apt-1", "admin-1", "ADMIN")
      expect(result.status).toBe("CANCELLED")
    })

    it("should let the patient cancel and notify the doctor", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        apt({ status: "CANCELLED" }),
      )

      await service.cancel("apt-1", "user-1", "PATIENT")
      // patient cancels → doctor gets the notification
      expect(notifications.createNotification).toHaveBeenCalled()
    })

    it("should not fail the mutation if the audit log errors", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        apt({ status: "CANCELLED" }),
      )
      ;(auditLogs.createLog as Mock).mockRejectedValue(new Error("boom"))

      const result = await service.cancel("apt-1", "user-1", "PATIENT")
      expect(result.status).toBe("CANCELLED")
    })
  })

  // ─── Update status (state machine) ────────────────────────────────────

  describe("updateStatus", () => {
    afterEach(() => vi.clearAllMocks())

    const base = {
      id: "apt-1",
      doctorId: "doc-1",
      patientId: "user-1",
      startTime: new Date("2026-08-02T00:30:00.000Z"),
      patient: { id: "user-1", name: "Patient" },
      doctor: { id: "doc-1", user: { id: "doc-user-1", name: "Doctor" } },
    }

    const updated = (status: string) => ({
      ...base,
      status,
      patient: { id: "user-1", name: "Patient" },
      doctor: { id: "doc-1", user: { id: "doc-user-1", name: "Doctor" } },
    })

    it("should throw NotFoundException if appointment does not exist", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(null)
      await expect(
        service.updateStatus("apt-1", "CONFIRMED", "user-1", "PATIENT"),
      ).rejects.toThrow(NotFoundException)
    })

    it("should throw ForbiddenException for an invalid state transition", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        ...base,
        status: "BOOKED",
      })
      await expect(
        service.updateStatus("apt-1", "COMPLETED", "user-1", "PATIENT"),
      ).rejects.toThrow(ForbiddenException)
    })

    it("should throw ForbiddenException when a doctor is not the assigned doctor", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        ...base,
        status: "BOOKED",
        doctorId: "other",
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue({
        id: "doc-1",
        userId: "doc-user-1",
      })
      await expect(
        service.updateStatus("apt-1", "CONFIRMED", "doc-user-1", "DOCTOR"),
      ).rejects.toThrow(ForbiddenException)
    })

    it("should throw ForbiddenException when the doctor profile is missing", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        ...base,
        status: "BOOKED",
      })
      prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)
      await expect(
        service.updateStatus("apt-1", "CONFIRMED", "doc-user-1", "DOCTOR"),
      ).rejects.toThrow(ForbiddenException)
    })

    it("should confirm a BOOKED appointment and notify the patient", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        ...base,
        status: "BOOKED",
      })
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        updated("CONFIRMED"),
      )

      const result = await service.updateStatus(
        "apt-1",
        "CONFIRMED",
        "user-1",
        "PATIENT",
      )
      expect(result.status).toBe("CONFIRMED")
      expect(notifications.createNotification).toHaveBeenCalled()
    })

    it("should mark an IN_PROGRESS appointment and notify", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        ...base,
        status: "CONFIRMED",
      })
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        updated("IN_PROGRESS"),
      )

      const result = await service.updateStatus(
        "apt-1",
        "IN_PROGRESS",
        "user-1",
        "PATIENT",
      )
      expect(result.status).toBe("IN_PROGRESS")
    })

    it("should complete an appointment and notify", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        ...base,
        status: "IN_PROGRESS",
      })
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        updated("COMPLETED"),
      )

      const result = await service.updateStatus(
        "apt-1",
        "COMPLETED",
        "user-1",
        "PATIENT",
      )
      expect(result.status).toBe("COMPLETED")
      expect(notifications.createNotification).toHaveBeenCalled()
    })

    it("should ignore a failed audit log but still return the update", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({
        ...base,
        status: "BOOKED",
      })
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(
        updated("CONFIRMED"),
      )
      ;(auditLogs.createLog as Mock).mockRejectedValue(new Error("boom"))

      const result = await service.updateStatus(
        "apt-1",
        "CONFIRMED",
        "user-1",
        "PATIENT",
      )
      expect(result.status).toBe("CONFIRMED")
    })
  })

  // ─── Reschedule ───────────────────────────────────────────────────────

  describe("reschedule", () => {
    afterEach(() => vi.clearAllMocks())

    const apt = (overrides: Record<string, unknown> = {}) => ({
      id: "apt-1",
      doctorId: "doc-1",
      patientId: "user-1",
      scheduleId: "sched-1",
      status: "BOOKED",
      startTime: new Date("2099-08-08T02:00:00.000Z"),
      patient: { id: "user-1", name: "Patient" },
      doctor: { id: "doc-1", user: { id: "doc-user-1", name: "Doctor" } },
      ...overrides,
    })

    const dto = {
      startTime: "2099-08-08T03:00:00.000Z",
      endTime: "2099-08-08T03:30:00.000Z",
    }

    const satSchema = {
      id: "sched-1",
      doctorId: "doc-1",
      slotDuration: 30,
      saturday: '["09:00-17:00"]',
    }

    const allDaySchema = {
      id: "sched-1",
      doctorId: "doc-1",
      slotDuration: 60,
      monday: '["00:00-24:00"]',
      tuesday: '["00:00-24:00"]',
      wednesday: '["00:00-24:00"]',
      thursday: '["00:00-24:00"]',
      friday: '["00:00-24:00"]',
      saturday: '["00:00-24:00"]',
      sunday: '["00:00-24:00"]',
    }

    it("should throw NotFoundException if appointment does not exist", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(null)
      await expect(service.reschedule("apt-1", dto, "user-1")).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should throw ForbiddenException if not the patient owner", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ patientId: "someone-else" }),
      )
      await expect(service.reschedule("apt-1", dto, "user-1")).rejects.toThrow(
        ForbiddenException,
      )
    })

    it("should throw UnprocessableEntityException inside the patient notice window", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ startTime: new Date(Date.now() + 60 * 60_000) }),
      )
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue(satSchema)

      await expect(
        service.reschedule("apt-1", dto, "user-1"),
      ).rejects.toMatchObject({
        status: 422,
        response: {
          code: "CANCELLATION_WINDOW",
          message: expect.stringContaining("at least 24 hours"),
          details: { hoursBeforeStart: 24 },
        },
      })
      expect(prisma.orm.public.Appointment.updateFirst).not.toHaveBeenCalled()
    })

    it("should throw NotFoundException if schedule is missing", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue(null)
      await expect(service.reschedule("apt-1", dto, "user-1")).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should throw NotFoundException if schedule belongs to a different doctor", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue({
        ...satSchema,
        doctorId: "other",
      })
      await expect(service.reschedule("apt-1", dto, "user-1")).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should throw BadRequest for a time outside the schedule", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue({
        ...satSchema,
        sunday: '["09:00-17:00"]',
        saturday: undefined,
      })
      await expect(service.reschedule("apt-1", dto, "user-1")).rejects.toThrow(
        BadRequestException,
      )
    })

    it("accepts a slot across UTC midnight that stays within one PHT day", async () => {
      // 23:00Z-00:00Z is 07:00-08:00 PHT on the same calendar day.
      const crossUtcMidnight = {
        startTime: "2099-08-07T23:00:00.000Z",
        endTime: "2099-08-08T00:00:00.000Z",
      }
      prisma.orm.public.Appointment.first
        .mockResolvedValueOnce(apt())
        .mockResolvedValueOnce(apt())
        .mockResolvedValueOnce(null)
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue(
        allDaySchema,
      )
      prisma.orm.public.TimeOff.first.mockResolvedValue(null)
      const rescheduled = apt({
        startTime: new Date(crossUtcMidnight.startTime),
      })
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(rescheduled)

      await expect(
        service.reschedule("apt-1", crossUtcMidnight, "user-1"),
      ).resolves.toEqual(rescheduled)
    })

    it("accepts a slot ending exactly at PHT midnight (24:00)", async () => {
      // 15:00Z-16:00Z is 23:00-24:00 PHT.
      const endsAtPhtMidnight = {
        startTime: "2099-08-07T15:00:00.000Z",
        endTime: "2099-08-07T16:00:00.000Z",
      }
      prisma.orm.public.Appointment.first
        .mockResolvedValueOnce(apt())
        .mockResolvedValueOnce(apt())
        .mockResolvedValueOnce(null)
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue(
        allDaySchema,
      )
      prisma.orm.public.TimeOff.first.mockResolvedValue(null)
      const rescheduled = apt({
        startTime: new Date(endsAtPhtMidnight.startTime),
      })
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(rescheduled)

      await expect(
        service.reschedule("apt-1", endsAtPhtMidnight, "user-1"),
      ).resolves.toEqual(rescheduled)
    })

    it("rejects an end just past PHT midnight", async () => {
      const pastPhtMidnight = {
        startTime: "2099-08-07T15:00:00.000Z",
        endTime: "2099-08-07T16:00:30.000Z",
      }
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue(
        allDaySchema,
      )

      await expect(
        service.reschedule("apt-1", pastPhtMidnight, "user-1"),
      ).rejects.toThrow(BadRequestException)
    })

    it("should throw ConflictException on overlapping time-off", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(apt())
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue(satSchema)
      prisma.orm.public.TimeOff.first.mockResolvedValue({ id: "to-1" })
      await expect(service.reschedule("apt-1", dto, "user-1")).rejects.toThrow(
        ConflictException,
      )
    })

    it("should throw ConflictException if current status is terminal", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(
        apt({ status: "COMPLETED" }),
      )
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue(satSchema)
      prisma.orm.public.TimeOff.first.mockResolvedValue(null)
      await expect(service.reschedule("apt-1", dto, "user-1")).rejects.toThrow(
        ConflictException,
      )
    })

    it("should throw ConflictException when the new slot is already taken", async () => {
      prisma.orm.public.Appointment.first
        .mockResolvedValueOnce(apt())
        .mockResolvedValueOnce(apt())
        .mockResolvedValueOnce({ id: "conflict-apt" })
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue(satSchema)
      prisma.orm.public.TimeOff.first.mockResolvedValue(null)
      await expect(service.reschedule("apt-1", dto, "user-1")).rejects.toThrow(
        ConflictException,
      )
    })

    it("should reschedule successfully and clear the reminder flag", async () => {
      prisma.orm.public.Appointment.first
        .mockResolvedValueOnce(apt())
        .mockResolvedValueOnce(apt())
        .mockResolvedValueOnce(null)
      prisma.orm.public.AvailabilitySchedule.first.mockResolvedValue(satSchema)
      prisma.orm.public.TimeOff.first.mockResolvedValue(null)
      const rescheduled = apt({ startTime: new Date(dto.startTime) })
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(rescheduled)

      const result = await service.reschedule("apt-1", dto, "user-1")
      expect(prisma.orm.public.Appointment.updateFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          startTime: new Date(dto.startTime),
          endTime: new Date(dto.endTime),
          status: "BOOKED",
          reminderSentAt: null,
        }),
      )
      expect(queryWhere(prisma.orm.public.Appointment.updateFirst)).toEqual({
        id: "apt-1",
      })
      expect(result).toEqual(rescheduled)
    })
  })

  // ─── Reminder cron ────────────────────────────────────────────────────

  describe("sendUpcomingReminders", () => {
    afterEach(() => vi.clearAllMocks())

    const appt = (overrides: Record<string, unknown> = {}) => ({
      id: "apt-1",
      patientId: "user-1",
      doctorId: "doc-1",
      startTime: new Date("2026-08-02T06:00:00.000Z"),
      patient: { id: "user-1", name: "Patient", email: "patient@x.com" },
      doctor: {
        id: "doc-1",
        user: { id: "doc-user-1", name: "Doctor", email: "doc@x.com" },
      },
      ...overrides,
    })

    it("should return zero when there are no upcoming appointments", async () => {
      prisma.orm.public.Appointment.all.mockResolvedValue([])
      const result = await service.sendUpcomingReminders()
      expect(result).toEqual({ sent: 0, total: 0 })
    })

    it("should remind patient + doctor and email both", async () => {
      prisma.orm.public.Appointment.all.mockResolvedValue([appt()])
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(appt())

      const result = await service.sendUpcomingReminders()
      expect(result).toEqual({ sent: 1, total: 1 })
      // in-app notifications for patient + doctor
      expect(notifications.createNotification).toHaveBeenCalledTimes(2)
      // emails to patient + doctor
      expect(email.sendAppointmentReminder).toHaveBeenCalledTimes(2)
      expect(prisma.orm.public.Appointment.updateFirst).toHaveBeenCalledWith({
        reminderSentAt: expect.any(Date),
      })
      expect(queryWhere(prisma.orm.public.Appointment.updateFirst)).toEqual({
        id: "apt-1",
      })
    })

    it("should skip a missing patient email but still email the doctor and count it", async () => {
      prisma.orm.public.Appointment.all.mockResolvedValue([
        appt({ patient: { id: "user-1", name: "P" } }),
      ])
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(appt())

      const result = await service.sendUpcomingReminders()
      expect(result.sent).toBe(1)
      expect(email.sendAppointmentReminder).toHaveBeenCalledTimes(1)
    })

    it("should not fail the cron when an email send rejects", async () => {
      prisma.orm.public.Appointment.all.mockResolvedValue([appt()])
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(appt())
      ;(email.sendAppointmentReminder as Mock)
        .mockRejectedValueOnce(new Error("smtp down"))
        .mockRejectedValueOnce(new Error("smtp down"))

      const result = await service.sendUpcomingReminders()
      expect(result.sent).toBe(1)
      expect(prisma.orm.public.Appointment.updateFirst).toHaveBeenCalled()
    })

    it("marks reminders sent even when one recipient's notification fails (no re-notify next hour)", async () => {
      const bad = appt({ id: "bad" })
      const ok = appt({ id: "ok" })
      prisma.orm.public.Appointment.all.mockResolvedValue([bad, ok])
      // The patient notification for `bad` fails; everything else succeeds
      ;(notifications.createNotification as Mock).mockRejectedValueOnce(
        new Error("push fail"),
      )
      prisma.orm.public.Appointment.updateFirst.mockResolvedValue(ok)

      const result = await service.sendUpcomingReminders()
      // Both appointments are considered processed — the failure is isolated
      expect(result).toEqual({ sent: 2, total: 2 })
      // bad: patient failed, doctor succeeded; ok: both succeeded
      expect(notifications.createNotification).toHaveBeenCalledTimes(4)
      // Both appointments are marked reminded → no duplicate notifications
      expect(prisma.orm.public.Appointment.updateFirst).toHaveBeenCalledTimes(2)
    })
  })
})
