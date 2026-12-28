import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryLimit,
  queryOffset,
  queryWhere,
} from "@test/mocks/prisma8"
import type { Mock } from "vitest"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { PrismaService } from "../prisma/prisma.service"
import { createConsultationInput } from "./records.contracts"
import { RecordsService } from "./records.service"

describe("RecordsService", () => {
  let service: RecordsService
  let prisma: Prisma8Mock
  let auditLogs: { createLog: Mock }

  beforeEach(async () => {
    prisma = createPrisma8Mock()
    auditLogs = { createLog: vi.fn() }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RecordsService,
        {
          provide: PrismaService,
          useValue: prisma as unknown as PrismaService,
        },
        {
          provide: AuditLogsService,
          useValue: auditLogs,
        },
      ],
    }).compile()

    service = module.get<RecordsService>(RecordsService)
  })

  it("createConsultation should throw when appointment is not completed", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.first.mockResolvedValue({
      id: "apt-1",
      doctorId: "doc-1",
      status: "CONFIRMED",
    })

    await expect(
      service.createConsultation("doctor-user", {
        appointmentId: "apt-1",
      }),
    ).rejects.toThrow(ConflictException)
  })

  it("createConsultation should throw if consultation already exists", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.first.mockResolvedValue({
      id: "apt-1",
      doctorId: "doc-1",
      status: "COMPLETED",
      reason: "Headache",
      symptoms: "Dizziness",
    })
    prisma.orm.public.Consultation.first.mockResolvedValue({ id: "cons-1" })

    await expect(
      service.createConsultation("doctor-user", {
        appointmentId: "apt-1",
      }),
    ).rejects.toThrow(ConflictException)
  })

  it("createConsultation should complete an in-progress appointment atomically", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.first.mockResolvedValue({
      id: "apt-1",
      doctorId: "doc-1",
      status: "IN_PROGRESS",
      reason: null,
      symptoms: null,
    })
    prisma.orm.public.Consultation.first.mockResolvedValue(null)
    prisma.orm.public.Consultation.create.mockResolvedValue({ id: "cons-1" })

    await service.createConsultation("doctor-user", {
      appointmentId: "apt-1",
      diagnosis: "Migraine",
    })

    expect(prisma.orm.public.Appointment.updateFirst).toHaveBeenCalledWith({
      status: "COMPLETED",
    })
    expect(queryWhere(prisma.orm.public.Appointment.updateFirst)).toEqual({
      id: "apt-1",
    })
    expect(prisma.transaction).toHaveBeenCalledTimes(1)
    expect(prisma.orm.public.Consultation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        afterVisitInstructions: null,
        followUpDate: null,
      }),
    )
  })

  it("publishes the validated summary with the chart without copying it to audit logs", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.first.mockResolvedValue({
      id: "apt-1",
      doctorId: "doc-1",
      status: "COMPLETED",
    })
    prisma.orm.public.Consultation.first.mockResolvedValue(null)
    prisma.orm.public.Consultation.create.mockResolvedValue({ id: "cons-1" })

    await service.createConsultation(
      "doctor-user",
      createConsultationInput.parse({
        appointmentId: "apt-1",
        doctorNotes: "Clinical chart findings",
        afterVisitSummary: {
          instructions: "  Bring the results to your next visit.  ",
          followUpDate: "2027-01-09",
        },
        prescriptions: [],
      }),
    )

    expect(prisma.orm.public.Consultation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        doctorNotes: "Clinical chart findings",
        afterVisitInstructions: "Bring the results to your next visit.",
        followUpDate: "2027-01-09",
      }),
    )
    expect(
      prisma.orm.public.Consultation.create.mock.calls[0][0],
    ).not.toHaveProperty("prescriptions")
    expect(auditLogs.createLog).toHaveBeenCalledTimes(1)
    expect(auditLogs.createLog).toHaveBeenCalledWith(
      "doctor-user",
      "Created consultation",
      "cons-1",
      "Appointment: apt-1",
    )
  })

  it.each([
    { instructions: "   ", followUpDate: "2027-01-09" },
    { instructions: "Bring the results.", followUpDate: "2027-02-30" },
    { instructions: "a".repeat(2001) },
  ])("rejects invalid after-visit summary input", (afterVisitSummary) => {
    expect(
      createConsultationInput.safeParse({
        appointmentId: "apt-1",
        afterVisitSummary,
      }).success,
    ).toBe(false)
  })

  it("createConsultation should create consultation with intake notes and prescriptions", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.first.mockResolvedValue({
      id: "apt-1",
      doctorId: "doc-1",
      status: "COMPLETED",
      reason: "Headache",
      symptoms: "Dizziness",
    })
    prisma.orm.public.Consultation.first.mockResolvedValue(null)
    prisma.orm.public.Consultation.create.mockResolvedValue({ id: "cons-1" })

    await service.createConsultation("doctor-user", {
      appointmentId: "apt-1",
      diagnosis: "Migraine",
      prescriptions: [
        {
          medicationName: "Paracetamol",
          dosage: "500mg",
          frequency: "BID",
          duration: "5 days",
        },
      ],
    })

    const createArg = prisma.orm.public.Consultation.create.mock.calls[0][0]
    expect(createArg).toEqual(
      expect.objectContaining({
        appointmentId: "apt-1",
        patientNotes: "Headache | Dizziness",
        diagnosis: "Migraine",
      }),
    )
    expect(createArg.prescriptions).toEqual(expect.any(Function))
    const nested = { create: vi.fn() }
    ;(createArg.prescriptions as (q: typeof nested) => unknown)(nested)
    expect(nested.create).toHaveBeenCalledWith([
      expect.objectContaining({ medicationName: "Paracetamol" }),
    ])
  })

  it("addPrescription should throw when doctor is not assigned", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue({
      id: "cons-1",
      appointment: { doctorId: "doc-999" },
    })
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })

    await expect(
      service.addPrescription("cons-1", "doctor-user", {
        medicationName: "Drug",
        dosage: "1",
        frequency: "daily",
        duration: "3 days",
      }),
    ).rejects.toThrow(ForbiddenException)
  })

  it("only returns the published summary to the patient who owns the appointment", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue({
      id: "cons-1",
      afterVisitInstructions: "Bring the results to your next visit.",
      followUpDate: "2027-01-09",
      appointment: {
        patientId: "patient-2",
        doctorId: "doc-1",
      },
    })

    await expect(
      service.getConsultationByAppointment("apt-1", "patient-1", "PATIENT"),
    ).rejects.toThrow(ForbiddenException)
    await expect(
      service.getConsultationByAppointment("apt-1", "patient-2", "PATIENT"),
    ).resolves.toMatchObject({
      afterVisitInstructions: "Bring the results to your next visit.",
      followUpDate: "2027-01-09",
    })
  })

  it("getConsultationByAppointment should throw when no consultation exists", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue(null)

    await expect(
      service.getConsultationByAppointment("apt-1", "patient-1", "PATIENT"),
    ).rejects.toThrow(NotFoundException)
  })

  it("addPrescription should throw when consultation is missing", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue(null)

    await expect(
      service.addPrescription("cons-404", "doctor-user", {
        medicationName: "Drug",
        dosage: "1",
        frequency: "daily",
        duration: "3 days",
      }),
    ).rejects.toThrow(NotFoundException)
  })

  it("createConsultation should throw when the doctor profile is missing", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)

    await expect(
      service.createConsultation("doctor-user", {
        appointmentId: "apt-1",
        doctorNotes: "notes",
        diagnosis: null,
        plan: null,
        prescriptions: [],
      }),
    ).rejects.toThrow(NotFoundException)
  })

  it("createConsultation should throw when the appointment is missing", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.first.mockResolvedValue(null)

    await expect(
      service.createConsultation("doctor-user", {
        appointmentId: "apt-1",
      }),
    ).rejects.toThrow(NotFoundException)
  })

  it("createConsultation should throw when the doctor is not assigned", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.first.mockResolvedValue({
      id: "apt-1",
      doctorId: "doc-999",
      status: "COMPLETED",
    })

    await expect(
      service.createConsultation("doctor-user", {
        appointmentId: "apt-1",
      }),
    ).rejects.toThrow(ForbiddenException)
  })

  it("createConsultation should throw when the appointment is not completed", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.first.mockResolvedValue({
      id: "apt-1",
      doctorId: "doc-1",
      status: "BOOKED",
    })

    await expect(
      service.createConsultation("doctor-user", {
        appointmentId: "apt-1",
      }),
    ).rejects.toThrow(ConflictException)
  })

  it("createConsultation should build prescriptions from the DTO", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.first.mockResolvedValue({
      id: "apt-1",
      doctorId: "doc-1",
      status: "COMPLETED",
      reason: "headache",
      symptoms: "mild",
    })
    prisma.orm.public.Consultation.first.mockResolvedValue(null)
    const created = { id: "cons-1", prescriptions: [] }
    prisma.orm.public.Consultation.create.mockResolvedValue(created)

    const result = await service.createConsultation("doctor-user", {
      appointmentId: "apt-1",
      doctorNotes: "notes",
      diagnosis: "dx",
      plan: "plan",
      prescriptions: [
        {
          medicationName: "Drug",
          dosage: "1",
          frequency: "daily",
          duration: "3 days",
          instructions: "after food",
        },
      ],
    })

    expect(result).toEqual(created)
    const createArg = prisma.orm.public.Consultation.create.mock.calls[0][0]
    expect(createArg).toEqual(
      expect.objectContaining({
        doctorNotes: "notes",
        diagnosis: "dx",
        plan: "plan",
        patientNotes: "headache | mild",
      }),
    )
    expect(createArg.prescriptions).toEqual(expect.any(Function))
    const nested = { create: vi.fn() }
    ;(createArg.prescriptions as (q: typeof nested) => unknown)(nested)
    expect(nested.create).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ medicationName: "Drug" }),
      ]),
    )
  })

  it("getPatientRecords should return paginated consultations", async () => {
    const items = [{ id: "cons-1" }]
    prisma.orm.public.Consultation.all.mockResolvedValue(items)
    prisma.orm.public.Consultation.aggregate.mockResolvedValue({ count: 1 })

    const result = await service.getPatientRecords("patient-1", 50, 0)
    expect(result).toEqual({ items, total: 1, limit: 50, offset: 0 })
    expect(queryLimit(prisma.orm.public.Consultation.all)).toBe(50)
    expect(queryOffset(prisma.orm.public.Consultation.all)).toBe(0)
  })

  it("getConsultation should throw when not found", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue(null)
    await expect(service.getConsultation("cons-1")).rejects.toThrow(
      NotFoundException,
    )
  })

  it("getConsultation should return a consultation", async () => {
    const cons = { id: "cons-1", prescriptions: [] }
    prisma.orm.public.Consultation.first.mockResolvedValue(cons)
    await expect(service.getConsultation("cons-1")).resolves.toEqual(cons)
  })

  it("addPrescription should succeed for the assigned doctor", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue({
      id: "cons-1",
      appointment: { doctorId: "doc-1" },
    })
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    const rx = { id: "rx-1" }
    prisma.orm.public.Prescription.create.mockResolvedValue(rx)

    const result = await service.addPrescription("cons-1", "doctor-user", {
      medicationName: "Drug",
      dosage: "1",
      frequency: "daily",
      duration: "3 days",
      instructions: "with food",
    })
    expect(result).toEqual(rx)
    expect(prisma.orm.public.Prescription.create).toHaveBeenCalledWith(
      expect.objectContaining({ instructions: "with food" }),
    )
  })

  it("addPrescription keeps the medication out of the audit trail", async () => {
    // Privacy finding P-1: the audit trail is readable by every admin and
    // retained for years, so it must record that a prescription was issued
    // without copying the clinical payload into it.
    prisma.orm.public.Consultation.first.mockResolvedValue({
      id: "cons-1",
      appointment: { doctorId: "doc-1" },
    })
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Prescription.create.mockResolvedValue({ id: "rx-1" })

    await service.addPrescription("cons-1", "doctor-user", {
      medicationName: "Amoxicillin",
      dosage: "500mg",
      frequency: "three times daily",
      duration: "7 days",
    })

    expect(auditLogs.createLog).toHaveBeenCalledTimes(1)
    const [, action, targetId, reason] = auditLogs.createLog.mock.calls[0]
    expect(action).toBe("Added prescription")
    expect(targetId).toBe("cons-1")
    expect(reason).toContain("rx-1")
    expect(reason).not.toContain("Amoxicillin")
    expect(reason).not.toContain("500mg")
    expect(reason).not.toContain("three times daily")
    expect(reason).not.toContain("7 days")
  })

  it("addPrescription should throw when the doctor profile is missing", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue({
      id: "cons-1",
      appointment: { doctorId: "doc-1" },
    })
    prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)

    await expect(
      service.addPrescription("cons-1", "doctor-user", {
        medicationName: "Drug",
        dosage: "1",
        frequency: "daily",
        duration: "3 days",
      }),
    ).rejects.toThrow(NotFoundException)
  })

  it("isDoctorAuthorized confirms identity when profile ids match", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({
      id: "doc-1",
      userId: "doctor-user",
    })
    await expect(
      service.isDoctorAuthorized("doctor-user", "doc-1"),
    ).resolves.toBe(true)
  })

  it("isDoctorAuthorized returns false on mismatch or missing profile", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({
      id: "doc-other",
    })
    await expect(
      service.isDoctorAuthorized("doctor-user", "doc-1"),
    ).resolves.toBe(false)
  })

  it("getConsultationByAppointment lets the admin through", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue({
      id: "cons-1",
      appointment: { id: "apt-1", patientId: "p", doctorId: "doc-1" },
    })
    const result = await service.getConsultationByAppointment(
      "apt-1",
      "admin-1",
      "ADMIN",
    )
    expect(result.id).toBe("cons-1")
  })

  it("getConsultationByAppointment lets the assigned doctor through", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue({
      id: "cons-1",
      appointment: { id: "apt-1", patientId: "p", doctorId: "doc-1" },
    })
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({
      id: "doc-1",
      userId: "doctor-user",
    })
    const result = await service.getConsultationByAppointment(
      "apt-1",
      "doctor-user",
      "DOCTOR",
    )
    expect(result.id).toBe("cons-1")
  })

  it("getConsultationByAppointment rejects an unrelated doctor", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue({
      id: "cons-1",
      appointment: { id: "apt-1", patientId: "p", doctorId: "doc-1" },
    })
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({
      id: "doc-other",
      userId: "doctor-user",
    })
    await expect(
      service.getConsultationByAppointment("apt-1", "doctor-user", "DOCTOR"),
    ).rejects.toThrow(ForbiddenException)
  })

  it("getConsultationByAppointment rejects unknown roles", async () => {
    prisma.orm.public.Consultation.first.mockResolvedValue({
      id: "cons-1",
      appointment: { id: "apt-1", patientId: "p", doctorId: "doc-1" },
    })
    await expect(
      service.getConsultationByAppointment("apt-1", "user-1", "SOMETHING"),
    ).rejects.toThrow(ForbiddenException)
  })

  it("getPatientPrescriptions returns paginated prescriptions", async () => {
    const items = [{ id: "rx-1" }]
    prisma.orm.public.Prescription.all.mockResolvedValue(items)
    prisma.orm.public.Prescription.aggregate.mockResolvedValue({ count: 1 })

    const result = await service.getPatientPrescriptions("patient-1", 10, 0)
    expect(result).toEqual({ items, total: 1, limit: 10, offset: 0 })
  })

  it("getDoctorPatients aggregates appointments per patient", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.aggregate.mockResolvedValue([
      { patientId: "p1", count: 2 },
      { patientId: "p2", count: 1 },
    ])
    prisma.orm.public.User.all.mockResolvedValue([
      { id: "p1", name: "Patient One", email: "p1@x.com" },
      { id: "p2", name: "Patient Two", email: "p2@x.com" },
    ])

    const result = await service.getDoctorPatients("doctor-user", 10, 0)
    expect(result.total).toBe(2)
    expect(result.items[0]).toEqual(
      expect.objectContaining({ id: "p1", appointmentCount: 2 }),
    )
  })

  it("getDoctorPatients throws when the doctor profile is missing", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue(null)
    await expect(service.getDoctorPatients("doctor-user")).rejects.toThrow(
      NotFoundException,
    )
  })

  it("getPatientRecordsForDoctor forbids records without a shared appointment", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.all.mockResolvedValue([])
    await expect(
      service.getPatientRecordsForDoctor("patient-1", "doctor-user"),
    ).rejects.toThrow(ForbiddenException)
  })

  it("getPatientRecordsForDoctor returns patient history", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.all.mockResolvedValue([{ id: "apt-1" }])
    prisma.orm.public.User.first.mockResolvedValue({
      id: "patient-1",
      name: "Patient",
      email: "p@x.com",
      patientProfile: { dob: null },
    })

    const result = await service.getPatientRecordsForDoctor(
      "patient-1",
      "doctor-user",
    )
    expect(result.patient.id).toBe("patient-1")
    expect(result.appointments).toHaveLength(1)
  })

  it("getPatientRecordsForDoctor throws when the patient is missing", async () => {
    prisma.orm.public.DoctorProfile.first.mockResolvedValue({ id: "doc-1" })
    prisma.orm.public.Appointment.all.mockResolvedValue([{ id: "apt-1" }])
    prisma.orm.public.User.first.mockResolvedValue(null)
    await expect(
      service.getPatientRecordsForDoctor("patient-1", "doctor-user"),
    ).rejects.toThrow(NotFoundException)
  })
})
