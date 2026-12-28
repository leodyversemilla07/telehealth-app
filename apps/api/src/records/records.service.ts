import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common"
import type { z } from "zod"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { PrismaService } from "../prisma/prisma.service"
import {
  createConsultationInput,
  createPrescriptionInput,
} from "./records.contracts"

// Single source of truth: the router's zod contracts. The retired
// class-validator DTO classes (records/dto) were type-only vestiges — the
// wire validation lives in the contracts, so the service types derive from
// them too.
type CreateConsultationDto = z.infer<typeof createConsultationInput>
type CreatePrescriptionDto = z.infer<typeof createPrescriptionInput>

@Injectable()
export class RecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /**
   * Create a consultation (with optional prescriptions) for a completed appointment.
   * Only the doctor assigned to the appointment may create the consultation.
   */
  async createConsultation(doctorUserId: string, dto: CreateConsultationDto) {
    // Resolve doctor profile from user ID
    const doctorProfile = await this.prisma.orm.public.DoctorProfile.where({
      userId: doctorUserId,
    }).first()
    if (!doctorProfile) {
      throw new NotFoundException("Doctor profile not found")
    }

    // Build prescriptions data if provided.
    const prescriptionsData = dto.prescriptions?.map((p) => ({
      medicationName: p.medicationName,
      dosage: p.dosage,
      frequency: p.frequency,
      duration: p.duration,
      instructions: p.instructions ?? null,
    }))

    // Complete the appointment and persist its clinical record atomically.
    // VideoService already completes an appointment when the room ends, while
    // non-video flows may still be IN_PROGRESS. Supporting both states avoids
    // a broken COMPLETED -> COMPLETED transition and, crucially, prevents a
    // completed appointment from being committed without its medical record.
    const consultation = await this.prisma.transaction(async (tx) => {
      const appointment = await tx.orm.public.Appointment.where({
        id: dto.appointmentId,
      }).first()
      if (!appointment) {
        throw new NotFoundException("Appointment not found")
      }

      if (appointment.doctorId !== doctorProfile.id) {
        throw new ForbiddenException(
          "You are not the doctor for this appointment",
        )
      }

      if (
        appointment.status !== "IN_PROGRESS" &&
        appointment.status !== "COMPLETED"
      ) {
        throw new ConflictException(
          "Consultation notes can only be created for an in-progress or completed appointment",
        )
      }

      const existing = await tx.orm.public.Consultation.where({
        appointmentId: dto.appointmentId,
      }).first()
      if (existing) {
        throw new ConflictException(
          "Consultation notes already exist for this appointment",
        )
      }

      if (appointment.status === "IN_PROGRESS") {
        await tx.orm.public.Appointment.where({
          id: dto.appointmentId,
        }).updateFirst({ status: "COMPLETED" })
      }

      // Preserve intake context from the appointment itself
      // (reason/symptoms); clinician-authored notes remain separate.
      const intakeNotes = [appointment.reason, appointment.symptoms]
        .filter((value): value is string => !!value)
        .join(" | ")

      return tx.orm.public.Consultation.include("prescriptions")
        .include("appointment", (appointment) =>
          appointment.select(
            "id",
            "patientId",
            "doctorId",
            "startTime",
            "endTime",
            "status",
          ),
        )
        .create({
          appointmentId: dto.appointmentId,
          patientNotes: intakeNotes || null,
          doctorNotes: dto.doctorNotes ?? null,
          diagnosis: dto.diagnosis ?? null,
          plan: dto.plan ?? null,
          afterVisitInstructions: dto.afterVisitSummary?.instructions ?? null,
          followUpDate: dto.afterVisitSummary?.followUpDate ?? null,
          ...(prescriptionsData?.length
            ? { prescriptions: (p) => p.create(prescriptionsData) }
            : {}),
        })
    })

    // Audit log
    await this.auditLogs.createLog(
      doctorUserId,
      "Created consultation",
      consultation.id,
      `Appointment: ${dto.appointmentId}`,
    )

    return consultation
  }

  /**
   * Get all consultations for a patient, including prescriptions.
   */
  async getPatientRecords(patientId: string, limit = 50, offset = 0) {
    const { items, total } = await this.prisma.transaction(async (tx) => {
      const items = await tx.orm.public.Consultation.where((consultation) =>
        consultation.appointment.some((appointment) =>
          appointment.patientId.eq(patientId),
        ),
      )
        .include("prescriptions")
        .include("appointment", (appointment) =>
          appointment
            .select("id", "startTime", "endTime")
            .include("doctor", (doctor) =>
              doctor
                .select("id", "specialty")
                .include("user", (user) => user.select("name")),
            ),
        )
        .orderBy((consultation) => consultation.createdAt.desc())
        .limit(limit)
        .offset(offset)
        .all()
      const total = (
        await tx.orm.public.Consultation.where((consultation) =>
          consultation.appointment.some((appointment) =>
            appointment.patientId.eq(patientId),
          ),
        ).aggregate((a) => ({ count: a.count() }))
      ).count
      return { items, total }
    })
    await this.auditLogs.createLog(
      patientId,
      "Viewed own medical records",
      patientId,
      `Records returned: ${items.length}`,
    )
    return { items, total, limit, offset }
  }

  /**
   * Get a single consultation by ID with prescriptions.
   */
  async getConsultation(id: string) {
    const consultation = await this.prisma.orm.public.Consultation.where({
      id,
    })
      .include("prescriptions")
      .include("appointment", (appointment) =>
        appointment
          .select("id", "patientId", "doctorId", "startTime", "endTime")
          .include("patient", (patient) =>
            patient.select("id", "name", "email"),
          )
          .include("doctor", (doctor) =>
            doctor
              .select("id", "specialty")
              .include("user", (user) => user.select("name")),
          ),
      )
      .first()
    if (!consultation) {
      throw new NotFoundException("Consultation not found")
    }
    return consultation
  }

  /**
   * Add a prescription to an existing consultation.
   * Only the doctor who owns the appointment may add prescriptions.
   */
  async addPrescription(
    consultationId: string,
    doctorUserId: string,
    dto: CreatePrescriptionDto,
  ) {
    const consultation = await this.prisma.orm.public.Consultation.where({
      id: consultationId,
    })
      .include("appointment")
      .first()
    if (!consultation) {
      throw new NotFoundException("Consultation not found")
    }

    // Verify doctor ownership
    const doctorProfile = await this.prisma.orm.public.DoctorProfile.where({
      userId: doctorUserId,
    }).first()
    if (!doctorProfile) {
      throw new NotFoundException("Doctor profile not found")
    }

    if (consultation.appointment.doctorId !== doctorProfile.id) {
      throw new ForbiddenException(
        "You are not the doctor for this consultation",
      )
    }

    const prescription = await this.prisma.orm.public.Prescription.create({
      consultationId,
      medicationName: dto.medicationName,
      dosage: dto.dosage,
      frequency: dto.frequency,
      duration: dto.duration,
      instructions: dto.instructions ?? null,
    })

    // Audit log. The medication and dosage are clinical data: the trail is
    // readable by every admin and retained for years, so it records *that*
    // a prescription was issued and points at the record, but never copies
    // the clinical payload into it (privacy finding P-1).
    await this.auditLogs.createLog(
      doctorUserId,
      "Added prescription",
      consultationId,
      `Prescription ${prescription.id}`,
    )

    return prescription
  }

  /**
   * Check whether a doctor (by user ID) is authorized for a given doctor profile ID.
   */
  async isDoctorAuthorized(
    doctorUserId: string,
    doctorProfileId: string,
  ): Promise<boolean> {
    const profile = await this.prisma.orm.public.DoctorProfile.where({
      userId: doctorUserId,
    }).first()
    return !!profile && profile.id === doctorProfileId
  }

  /**
   * Get a consultation by its associated appointment ID.
   */
  async getConsultationByAppointment(
    appointmentId: string,
    userId: string,
    role: string,
  ) {
    const consultation = await this.prisma.orm.public.Consultation.where({
      appointmentId,
    })
      .include("prescriptions")
      .include("appointment", (appointment) =>
        appointment
          .select("id", "patientId", "doctorId", "startTime", "endTime")
          .include("patient", (patient) =>
            patient.select("id", "name", "email"),
          )
          .include("doctor", (doctor) =>
            doctor
              .select("id", "specialty")
              .include("user", (user) => user.select("name")),
          ),
      )
      .first()
    if (!consultation) {
      throw new NotFoundException("Consultation not found")
    }
    const appointment = consultation.appointment
    if (!appointment) {
      throw new NotFoundException("Consultation not found")
    }

    // Authorization checks
    if (role === "PATIENT") {
      if (appointment.patientId !== userId) {
        throw new ForbiddenException("Not your medical record")
      }
    } else if (role === "DOCTOR") {
      const isAuthorized = await this.isDoctorAuthorized(
        userId,
        appointment.doctorId,
      )
      if (!isAuthorized) {
        throw new ForbiddenException("Not your medical record")
      }
    } else if (role !== "ADMIN") {
      throw new ForbiddenException("Not your medical record")
    }

    await this.auditLogs.createLog(
      userId,
      "Viewed consultation record",
      appointment.patientId,
      `Appointment: ${appointmentId}; consultation: ${consultation.id}`,
    )
    return consultation
  }

  /**
   * Get all prescriptions for a patient across all consultations.
   */
  async getPatientPrescriptions(patientId: string, limit = 50, offset = 0) {
    const { items, total } = await this.prisma.transaction(async (tx) => {
      const items = await tx.orm.public.Prescription.where((prescription) =>
        prescription.consultation.some((consultation) =>
          consultation.appointment.some((appointment) =>
            appointment.patientId.eq(patientId),
          ),
        ),
      )
        .include("consultation", (consultation) =>
          consultation
            .select("id", "diagnosis")
            .include("appointment", (appointment) =>
              appointment
                .select("startTime")
                .include("doctor", (doctor) =>
                  doctor
                    .select("id", "specialty")
                    .include("user", (user) => user.select("name")),
                ),
            ),
        )
        .orderBy((prescription) => prescription.createdAt.desc())
        .limit(limit)
        .offset(offset)
        .all()
      const total = (
        await tx.orm.public.Prescription.where((prescription) =>
          prescription.consultation.some((consultation) =>
            consultation.appointment.some((appointment) =>
              appointment.patientId.eq(patientId),
            ),
          ),
        ).aggregate((a) => ({ count: a.count() }))
      ).count
      return { items, total }
    })
    await this.auditLogs.createLog(
      patientId,
      "Viewed own prescriptions",
      patientId,
      `Prescriptions returned: ${items.length}`,
    )
    return { items, total, limit, offset }
  }

  // ─── Doctor: Access patient records ──────────────────────────────────

  /**
   * Get all patients a doctor has seen, with appointment counts.
   */
  async getDoctorPatients(doctorUserId: string, limit = 50, offset = 0) {
    const doctorProfile = await this.prisma.orm.public.DoctorProfile.where({
      userId: doctorUserId,
    }).first()
    if (!doctorProfile) {
      throw new NotFoundException("Doctor profile not found")
    }

    // Use groupBy to count appointments per patient without fetching all records
    const grouped = await this.prisma.orm.public.Appointment.where({
      doctorId: doctorProfile.id,
    })
      .groupBy("patientId")
      .aggregate((a) => ({ count: a.count() }))
    const sorted = [...grouped].sort((a, b) => b.count - a.count)
    const page = sorted.slice(offset, offset + limit)

    const patientIds = page.map((g) => g.patientId)
    const patients = await this.prisma.orm.public.User.where((user) =>
      user.id.in(patientIds),
    )
      .select("id", "name", "email")
      .all()
    const patientById = new Map(patients.map((p) => [p.id, p]))

    // The patient rows came from these IDs, so the map lookups always hit;
    // a safe accessor keeps the returned type free of `| undefined` (which
    // previously forced `as unknown as` casts at the tRPC boundary).
    const items = page.map((g) => {
      const p = patientById.get(g.patientId)
      return {
        id: p?.id ?? g.patientId,
        name: p?.name ?? null,
        email: p?.email ?? "",
        appointmentCount: g.count,
      }
    })

    return { items, total: sorted.length, limit, offset }
  }

  /**
   * Get a patient's full medical history for the doctor.
   * Only returns records from appointments belonging to this doctor.
   */
  async getPatientRecordsForDoctor(patientId: string, doctorUserId: string) {
    const doctorProfile = await this.prisma.orm.public.DoctorProfile.where({
      userId: doctorUserId,
    }).first()
    if (!doctorProfile) {
      throw new NotFoundException("Doctor profile not found")
    }

    // Verify the doctor has at least one appointment with this patient
    // before exposing any PII or medical data.
    const appointments = await this.prisma.orm.public.Appointment.where({
      doctorId: doctorProfile.id,
      patientId,
    })
      .include("consultation", (consultation) =>
        consultation.include("prescriptions"),
      )
      .orderBy((appointment) => appointment.startTime.desc())
      .all()

    if (appointments.length === 0) {
      throw new ForbiddenException(
        "No appointments found between this doctor and patient",
      )
    }

    // Now safe to fetch patient info
    const patient = await this.prisma.orm.public.User.where({ id: patientId })
      .select("id", "name", "email")
      .include("patientProfile", (profile) =>
        profile.select(
          "dob",
          "sex",
          "phone",
          "address",
          "philhealthNumber",
          "weight",
          "height",
          "medicalHistory",
        ),
      )
      .first()
    if (!patient) {
      throw new NotFoundException("Patient not found")
    }

    await this.auditLogs.createLog(
      doctorUserId,
      "Viewed patient medical history",
      patientId,
      `Appointments returned: ${appointments.length}`,
    )

    return { patient, appointments }
  }
}
