import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common"
import { Cron, CronExpression } from "@nestjs/schedule"
import { type AppointmentStatus, and, SqlQueryError } from "@telehealth/db"
import {
  CONSULTATION_DATA_SHARING_CONSENT_TYPE,
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  formatPHTFull,
  REMOTE_CONSULTATION_CONSENT_TYPE,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import type { z } from "zod"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { ERROR_CODES } from "../common/errors/error-codes"
import { EmailService } from "../common/services/email.service"
import { NotificationsService } from "../notifications/notifications.service"
import { PaymentsService } from "../payments/payments.service"
import { PrismaService } from "../prisma/prisma.service"
import { RedisService } from "../redis/redis.service"
import {
  createAppointmentInput,
  rescheduleAppointmentInput,
} from "./appointments.contracts"

// Single source of truth: the router's zod contracts (the retired
// class-validator DTO classes in appointments/dto were type-only vestiges).
type CreateAppointmentDto = z.infer<typeof createAppointmentInput>
type RescheduleAppointmentDto = Omit<
  z.infer<typeof rescheduleAppointmentInput>,
  "id" // id is a separate first argument to reschedule()
>

const VALID_TRANSITIONS: Record<string, string[]> = {
  BOOKED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
}

/** Statuses treated as "upcoming" vs "past" for list scoping. */
const ACTIVE_STATUSES: AppointmentStatus[] = [
  "BOOKED",
  "CONFIRMED",
  "IN_PROGRESS",
]
const TERMINAL_STATUSES: AppointmentStatus[] = ["COMPLETED", "CANCELLED"]

type DayKey =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday"

const DAY_BY_INDEX: Record<number, DayKey> = {
  0: "sunday",
  1: "monday",
  2: "tuesday",
  3: "wednesday",
  4: "thursday",
  5: "friday",
  6: "saturday",
}

@Injectable()
export class AppointmentsService {
  private readonly logger = new Logger(AppointmentsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly auditLogs: AuditLogsService,
    private readonly email: EmailService,
    private readonly redis: RedisService,
    private readonly payments: PaymentsService,
  ) {}

  /**
   * Require the patient to accept the current consultation data-sharing
   * notice. This is deliberately separate from the account-wide data_sharing
   * preference: consent for one doctor must not silently authorize AI
   * processing or sharing with another provider.
   */
  private requireConsultationDataSharingConsent(dto: CreateAppointmentDto) {
    const consent = dto.consultationDataSharingConsent
    if (
      !consent?.granted ||
      consent.version !== CONSULTATION_DATA_SHARING_NOTICE_VERSION
    ) {
      throw new ForbiddenException({
        code: ERROR_CODES.PRIVACY_CONSENT_REQUIRED,
        message:
          "Explicit consent is required before a consultation can be booked",
        details: {
          requiredVersion: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
        },
      })
    }
    return consent
  }

  /**
   * Require the patient to acknowledge the remote-consultation notice.
   *
   * This is deliberately separate from the data-sharing consent: agreeing to
   * share information with a doctor is a different decision from agreeing to
   * be examined and treated over video, and the regulatory review asks for
   * both.
   */
  private requireRemoteConsultationConsent(dto: CreateAppointmentDto) {
    const consent = dto.remoteConsultationConsent
    if (
      !consent?.granted ||
      consent.version !== REMOTE_CONSULTATION_NOTICE_VERSION
    ) {
      throw new ForbiddenException({
        code: ERROR_CODES.REMOTE_CONSENT_REQUIRED,
        message:
          "Consent to the remote consultation is required before a consultation can be booked",
        details: {
          requiredVersion: REMOTE_CONSULTATION_NOTICE_VERSION,
        },
      })
    }
    return consent
  }

  /**
   * Enforce the patient notice window for cancellation and rescheduling.
   * The check is one-sided on purpose: it blocks changes inside the window AND
   * after the appointment has started (an IN_PROGRESS or never-completed slot
   * must go through the doctor/admin, not be changed retroactively by the
   * patient).
   */
  private assertPatientNoticeWindow(
    startTime: Date,
    action: "Cancellations" | "Reschedules",
  ) {
    const windowHours = Number(process.env.CANCELLATION_WINDOW_HOURS) || 24
    const msUntilStart = startTime.getTime() - Date.now()
    if (msUntilStart < windowHours * 3_600_000) {
      throw new UnprocessableEntityException({
        code: ERROR_CODES.CANCELLATION_WINDOW,
        message: `${action} are only allowed at least ${windowHours} hours before the scheduled appointment time.`,
        details: { hoursBeforeStart: windowHours },
      })
    }
  }

  /**
   * Translate the PostgreSQL active-slot exclusion constraint (and its legacy
   * exact-slot unique index) into the stable domain error clients expect.
   */
  private async withSlotConflictTranslation<T>(
    operation: () => Promise<T>,
  ): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      if (SqlQueryError.is(error)) {
        const detail = [error.message, error.detail, error.constraint]
          .filter(Boolean)
          .join(" ")
        const isSlotConstraint =
          error.sqlState === "23505" ||
          ((error.sqlState === "23P01" || detail.includes("23P01")) &&
            detail.includes("appointments_doctor_active_time_excl"))

        if (isSlotConstraint) {
          throw new ConflictException({
            code: ERROR_CODES.SLOT_UNAVAILABLE,
            message: "This time slot is already booked",
          })
        }
      }
      throw error
    }
  }

  private parseIsoTimeRange(startIso: string, endIso: string) {
    const start = new Date(startIso)
    const end = new Date(endIso)

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException("Invalid appointment datetime")
    }

    if (end <= start) {
      throw new BadRequestException("endTime must be later than startTime")
    }

    return { start, end }
  }

  private parseScheduleWindows(
    raw: string,
  ): Array<{ start: number; end: number }> {
    try {
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []

      const windows: Array<{ start: number; end: number }> = []

      for (const entry of parsed) {
        if (typeof entry !== "string") continue
        const [startStr, endStr] = entry.split("-")
        if (!startStr || !endStr) continue

        const [startH, startM] = startStr.split(":").map(Number)
        const [endH, endM] = endStr.split(":").map(Number)

        if (
          [startH, startM, endH, endM].some(
            (value) => Number.isNaN(value) || value === undefined,
          )
        ) {
          continue
        }

        const start = (startH ?? 0) * 60 + (startM ?? 0)
        const end = (endH ?? 0) * 60 + (endM ?? 0)

        if (end > start) {
          windows.push({ start, end })
        }
      }

      return windows
    } catch (err) {
      this.logger.debug(`Failed to parse schedule windows: ${String(err)}`)
      return []
    }
  }

  private isWithinSchedule(
    schedule: Record<string, unknown> & { slotDuration: number },
    start: Date,
    end: Date,
  ): boolean {
    // The dates are stored as UTC. Convert to PHT (UTC+8) explicitly so the
    // schedule comparison works regardless of server timezone.
    const phtOffsetMs = 8 * 60 * 60 * 1000
    const dayMs = 24 * 60 * 60 * 1000

    const phtStart = new Date(start.getTime() + phtOffsetMs)
    const phtEnd = new Date(end.getTime() + phtOffsetMs)

    // Compare calendar days in PHT, not UTC: a 07:00-08:00 PHT appointment
    // crosses UTC midnight (23:00Z-00:00Z) but is still a valid same-day slot.
    const phtStartDay = Date.UTC(
      phtStart.getUTCFullYear(),
      phtStart.getUTCMonth(),
      phtStart.getUTCDate(),
    )
    const phtEndDay = Date.UTC(
      phtEnd.getUTCFullYear(),
      phtEnd.getUTCMonth(),
      phtEnd.getUTCDate(),
    )
    const dayDiff = (phtEndDay - phtStartDay) / dayMs

    const phtStartMinutes =
      phtStart.getUTCHours() * 60 + phtStart.getUTCMinutes()
    const rawPhtEndMinutes = phtEnd.getUTCHours() * 60 + phtEnd.getUTCMinutes()

    // Only slots within one PHT calendar day are valid, except a slot ending
    // exactly at the next PHT midnight ("24:00" on the previous day's
    // schedule).
    const endsAtNextPhtMidnight =
      dayDiff === 1 &&
      phtEnd.getUTCHours() === 0 &&
      phtEnd.getUTCMinutes() === 0 &&
      phtEnd.getUTCSeconds() === 0 &&
      phtEnd.getUTCMilliseconds() === 0
    if (dayDiff !== 0 && !endsAtNextPhtMidnight) {
      return false
    }

    const dayKey = DAY_BY_INDEX[phtStart.getUTCDay()]
    if (!dayKey) return false

    const rawDaySchedule = schedule[dayKey]
    if (typeof rawDaySchedule !== "string") return false

    const windows = this.parseScheduleWindows(rawDaySchedule)
    if (windows.length === 0) return false

    // Normalize a PHT-midnight end back onto the starting day's clock so
    // window/duration math sees a full 24h clock instead of 00:00.
    const phtEndMinutes = dayDiff * 24 * 60 + rawPhtEndMinutes
    const duration = phtEndMinutes - phtStartMinutes

    if (duration <= 0) return false
    if (schedule.slotDuration <= 0) return false

    return windows.some((window) => {
      const insideWindow =
        phtStartMinutes >= window.start && phtEndMinutes <= window.end
      const slotAligned =
        (phtStartMinutes - window.start) % schedule.slotDuration === 0 &&
        duration % schedule.slotDuration === 0
      return insideWindow && slotAligned
    })
  }

  /**
   * Book a new appointment.
   */
  async create(
    userId: string,
    dto: CreateAppointmentDto,
    clientIp?: string | null,
  ) {
    // Validate both consents before any database work. The accepted notices
    // and their versions are persisted in the same transaction as the
    // appointment.
    const consent = this.requireConsultationDataSharingConsent(dto)
    const remoteConsent = this.requireRemoteConsultationConsent(dto)

    const profile = await this.prisma.orm.public.PatientProfile.where({
      userId,
    }).first()
    if (!profile) {
      throw new NotFoundException(
        "Patient profile not found. Complete your profile first.",
      )
    }

    const { start, end } = this.parseIsoTimeRange(dto.startTime, dto.endTime)
    if (start <= new Date()) {
      throw new BadRequestException(
        "Appointment start time must be in the future",
      )
    }

    // Verify the doctor account is active, approved, and currently licensed.
    // Discovery filters are not an authorization boundary: callers can submit
    // a previously observed profile id directly, so booking must repeat every
    // eligibility check.
    const doctor = await this.prisma.orm.public.DoctorProfile.where({
      id: dto.doctorId,
    })
      .include("user", (user) => user.select("role", "banned", "banExpires"))
      .first()
    if (!doctor) throw new NotFoundException("Doctor not found")
    const doctorUser = doctor.user
    if (!doctorUser) throw new NotFoundException("Doctor not found")
    if (!doctor.isApproved) {
      throw new ForbiddenException("Doctor is not yet approved")
    }
    if (doctor.prcLicenseExpiry <= new Date()) {
      throw new ForbiddenException({
        code: ERROR_CODES.LICENSE_EXPIRED,
        message: "Doctor's professional license has expired",
      })
    }
    const activelyBanned =
      doctorUser.banned &&
      (!doctorUser.banExpires || doctorUser.banExpires > new Date())
    if (doctorUser.role !== "DOCTOR" || activelyBanned) {
      throw new ForbiddenException("Doctor is not available for booking")
    }

    // Verify schedule belongs to doctor
    const schedule = await this.prisma.orm.public.AvailabilitySchedule.where({
      id: dto.scheduleId,
    }).first()
    if (!schedule || schedule.doctorId !== dto.doctorId)
      throw new NotFoundException("Schedule not found for this doctor")

    if (!this.isWithinSchedule(schedule, start, end)) {
      throw new BadRequestException(
        "Selected appointment time is outside doctor availability",
      )
    }

    // Check for double-booking and create appointment atomically
    const appointment = await this.withSlotConflictTranslation(() =>
      this.prisma.transaction(async (tx) => {
        // Re-check time-off inside transaction to prevent race conditions
        const overlappingTimeOff = await tx.orm.public.TimeOff.where(
          (timeOff) =>
            and(
              timeOff.scheduleId.eq(schedule.id),
              timeOff.startDate.lt(end),
              timeOff.endDate.gt(start),
            ),
        ).first()
        if (overlappingTimeOff) {
          throw new ConflictException(
            "Doctor is unavailable during the selected time window",
          )
        }

        const overlapping = await tx.orm.public.Appointment.where(
          (appointment) =>
            and(
              appointment.doctorId.eq(dto.doctorId),
              appointment.status.in(["BOOKED", "CONFIRMED", "IN_PROGRESS"]),
              appointment.startTime.lt(end),
              appointment.endTime.gt(start),
            ),
        ).first()
        if (overlapping) {
          throw new ConflictException({
            code: ERROR_CODES.SLOT_UNAVAILABLE,
            message: "This time slot is already booked",
          })
        }

        const appointment = await tx.orm.public.Appointment.include(
          "patient",
          (patient) => patient.select("id", "name", "email", "image"),
        )
          .include("doctor", (doctor) =>
            doctor
              .select("id", "specialty", "pricePerVisit", "clinicAddress")
              .include("user", (user) =>
                user.select("id", "name", "email", "image"),
              ),
          )
          .create({
            patientId: userId,
            doctorId: dto.doctorId,
            scheduleId: dto.scheduleId,
            startTime: start,
            endTime: end,
            reason: dto.reason ?? null,
            symptoms: dto.symptoms ?? null,
            type: dto.type ?? "VIDEO",
          })

        // The appointment and its proof of consent must commit together. If
        // this insert fails, the transaction rolls the appointment back too.
        await tx.orm.public.ConsentLog.create({
          userId,
          consentType: CONSULTATION_DATA_SHARING_CONSENT_TYPE,
          granted: true,
          appointmentId: appointment.id,
          policyVersion: consent.version,
          ipAddress: clientIp ?? null,
        })

        // The remote-consultation acknowledgement is a separate decision and
        // a separate notice, so it gets its own consent record.
        await tx.orm.public.ConsentLog.create({
          userId,
          consentType: REMOTE_CONSULTATION_CONSENT_TYPE,
          granted: true,
          appointmentId: appointment.id,
          policyVersion: remoteConsent.version,
          ipAddress: clientIp ?? null,
        })

        return appointment
      }),
    )

    // Audit logs (best-effort, don't fail the completed booking). The consent
    // event identifies both the patient actor and the scoped appointment.
    try {
      await this.auditLogs.createLog(
        userId,
        "Booked appointment",
        appointment.id,
        `Type: ${appointment.type}`,
      )
    } catch (err) {
      this.logger.error("Failed to create appointment audit log:", err)
    }

    try {
      await this.auditLogs.createLog(
        userId,
        "Granted consultation data sharing consent",
        appointment.id,
        `Notice version: ${consent.version}; Doctor profile: ${appointment.doctorId}`,
      )
    } catch (err) {
      this.logger.error("Failed to create consent audit log:", err)
    }

    try {
      await this.auditLogs.createLog(
        userId,
        "Granted remote consultation consent",
        appointment.id,
        `Notice version: ${remoteConsent.version}; Modality: ${appointment.type}`,
      )
    } catch (err) {
      this.logger.error("Failed to create remote consent audit log:", err)
    }

    // Trigger push notifications
    try {
      const formattedTime = formatPHTFull(appointment.startTime)
      const appointmentUser = appointment.doctor?.user
      const appointmentPatient = appointment.patient
      if (appointmentUser && appointmentPatient) {
        // Notify the Doctor
        await this.notifications.createNotification(
          appointmentUser.id,
          "APPOINTMENT_CONFIRMATION",
          "New Appointment Booked",
          `Patient ${appointmentPatient.name ?? "Someone"} has booked a ${appointment.type.toLowerCase()} consultation with you on ${formattedTime}.`,
          `/doctor/consultations/${appointment.id}`,
        )
        // Notify the Patient
        await this.notifications.createNotification(
          appointment.patientId,
          "APPOINTMENT_CONFIRMATION",
          "Appointment Booked Successfully",
          `Your ${appointment.type.toLowerCase()} consultation with Dr. ${appointmentUser.name ?? "Doctor"} is booked for ${formattedTime}.`,
          `/patient/appointments/${appointment.id}`,
        )
      }
    } catch (err) {
      this.logger.error("Failed to send booking notifications:", err)
    }

    return appointment
  }

  /**
   * List appointments for the current user (patient or doctor).
   * `scope` mirrors the SRS route map: "upcoming" = active appointments,
   * "history" = terminal appointments (completed/cancelled).
   */
  async findMyAppointments(
    userId: string,
    role: string,
    limit = 50,
    offset = 0,
    scope: "all" | "upcoming" | "history" = "all",
  ) {
    const scoped = this.prisma.orm.public.Appointment.where((appointment) => {
      if (role === "DOCTOR") {
        return appointment.doctor.some((doctor) => doctor.userId.eq(userId))
      }
      return appointment.patientId.eq(userId)
    }).with((appointments) => {
      if (scope === "upcoming") {
        return appointments.where((appointment) =>
          appointment.status.in(ACTIVE_STATUSES),
        )
      }
      if (scope === "history") {
        return appointments.where((appointment) =>
          appointment.status.in(TERMINAL_STATUSES),
        )
      }
      return undefined
    })

    const [items, totalResult] = await Promise.all([
      scoped
        .include("patient", (patient) =>
          patient.select("id", "name", "email", "image"),
        )
        .include("doctor", (doctor) =>
          doctor
            .select("id", "specialty", "pricePerVisit", "clinicAddress")
            .include("user", (user) =>
              user.select("id", "name", "email", "image"),
            ),
        )
        .orderBy((appointment) => appointment.startTime.asc())
        .limit(limit)
        .offset(offset)
        .all(),
      scoped.aggregate((a) => ({ count: a.count() })),
    ])

    return { items, total: totalResult.count, limit, offset }
  }

  /**
   * Get a single appointment by ID.
   */
  async findOne(id: string, userId: string, role: string) {
    const appt = await this.prisma.orm.public.Appointment.where({ id })
      .include("patient", (patient) =>
        patient.select("id", "name", "email", "image"),
      )
      .include("doctor", (doctor) =>
        doctor
          .select("id", "specialty", "pricePerVisit", "clinicAddress")
          .include("user", (user) =>
            user.select("id", "name", "email", "image"),
          ),
      )
      .first()
    if (!appt) throw new NotFoundException("Appointment not found")

    // Authorization: patient or assigned doctor or admin
    if (appt.patientId !== userId && role !== "ADMIN") {
      if (role === "DOCTOR") {
        const profile = await this.prisma.orm.public.DoctorProfile.where({
          userId,
        }).first()
        if (!profile || profile.id !== appt.doctorId)
          throw new ForbiddenException("Not your appointment")
      } else {
        throw new ForbiddenException("Not your appointment")
      }
    }

    return appt
  }

  /**
   * Update appointment status with state machine validation.
   * Uses $transaction to prevent race conditions on concurrent status updates.
   */
  async updateStatus(
    id: string,
    status: AppointmentStatus,
    userId: string,
    role: string,
  ) {
    const { result: updated, fromStatus } = await this.prisma.transaction(
      async (tx) => {
        const appt = await tx.orm.public.Appointment.where({ id }).first()
        if (!appt) throw new NotFoundException("Appointment not found")

        // Validate state transition
        const allowed = VALID_TRANSITIONS[appt.status] ?? []
        if (!allowed.includes(status)) {
          throw new ForbiddenException(
            `Cannot transition from "${appt.status}" to "${status}". Allowed: ${allowed.join(", ") || "none"}`,
          )
        }

        // Check permissions
        if (role === "DOCTOR") {
          const profile = await tx.orm.public.DoctorProfile.where({
            userId,
          }).first()
          if (!profile || profile.id !== appt.doctorId)
            throw new ForbiddenException("Not your appointment")
        }

        const result = await tx.orm.public.Appointment.where({ id })
          .include("patient", (patient) =>
            patient.select("id", "name", "email", "image"),
          )
          .include("doctor", (doctor) =>
            doctor
              .select("id", "specialty", "pricePerVisit", "clinicAddress")
              .include("user", (user) =>
                user.select("id", "name", "email", "image"),
              ),
          )
          .updateFirst({ status })
        if (!result) throw new NotFoundException("Appointment not found")
        return { result, fromStatus: appt.status }
      },
    )

    // Audit log (after transaction succeeds, best-effort) — record the
    // pre-transition status captured inside the transaction.
    try {
      await this.auditLogs.createLog(
        userId,
        `Appointment status -> ${status}`,
        id,
        `From: ${fromStatus}`,
      )
    } catch (err) {
      this.logger.error("Failed to create audit log:", err)
    }

    // Trigger status change notifications
    try {
      const formattedTime = formatPHTFull(updated.startTime)
      const doctorName = updated.doctor?.user?.name ?? "Doctor"
      if (status === "CONFIRMED") {
        await this.notifications.createNotification(
          updated.patientId,
          "APPOINTMENT_CONFIRMATION",
          "Appointment Confirmed",
          `Your consultation on ${formattedTime} has been confirmed by Dr. ${doctorName}.`,
        )
      } else if (status === "IN_PROGRESS") {
        await this.notifications.createNotification(
          updated.patientId,
          "APPOINTMENT_REMINDER",
          "Consultation Started",
          `Your consultation room with Dr. ${doctorName} is ready. Join the call now!`,
        )
      } else if (status === "COMPLETED") {
        await this.notifications.createNotification(
          updated.patientId,
          "SYSTEM",
          "Consultation Completed",
          `Your consultation with Dr. ${doctorName} has ended. You can view your medical records under the Medical Records tab.`,
        )
      }
    } catch (err) {
      this.logger.error("Failed to send status update notifications:", err)
    }

    return updated
  }

  /**
   * Cancel an appointment.
   * Uses $transaction to prevent race conditions on concurrent cancellations.
   */
  async cancel(id: string, userId: string, role: string) {
    const { result: cancelled, fromStatus } = await this.prisma.transaction(
      async (tx) => {
        const appt = await tx.orm.public.Appointment.where({ id }).first()
        if (!appt) throw new NotFoundException("Appointment not found")

        if (appt.status === "COMPLETED" || appt.status === "CANCELLED") {
          throw new ConflictException("Cannot cancel this appointment")
        }

        // Verify ownership
        if (appt.patientId !== userId && role !== "ADMIN") {
          if (role === "DOCTOR") {
            const profile = await tx.orm.public.DoctorProfile.where({
              userId,
            }).first()
            if (!profile || profile.id !== appt.doctorId)
              throw new ForbiddenException("Not your appointment")
          } else {
            throw new ForbiddenException("Not your appointment")
          }
        }

        // F-APPT-05 / SRS CANCELLATION_WINDOW: patients may only cancel at
        // least the configured notice period before the appointment start time.
        if (role === "PATIENT") {
          this.assertPatientNoticeWindow(appt.startTime, "Cancellations")
        }

        const result = await tx.orm.public.Appointment.where({ id })
          .include("patient", (patient) =>
            patient.select("id", "name", "email", "image"),
          )
          .include("doctor", (doctor) =>
            doctor
              .select("id", "specialty", "pricePerVisit", "clinicAddress")
              .include("user", (user) =>
                user.select("id", "name", "email", "image"),
              ),
          )
          .updateFirst({ status: "CANCELLED" })
        if (!result) throw new NotFoundException("Appointment not found")
        return { result, fromStatus: appt.status }
      },
    )

    // A cancelled appointment must not stay payable: unfinished checkouts are
    // closed so the patient is not charged for a consultation that will not
    // happen. (A settled payment is refunded explicitly by an admin — see
    // payments.refund.)
    try {
      await this.payments.cancelPendingPayments(id)
    } catch (err) {
      this.logger.error("Failed to cancel pending payments:", err)
    }

    // Audit log (after transaction succeeds, best-effort) — record the
    // status we cancelled from, captured inside the transaction.
    try {
      await this.auditLogs.createLog(
        userId,
        "Cancelled appointment",
        id,
        `Original status: ${fromStatus}`,
      )
    } catch (err) {
      this.logger.error("Failed to create audit log:", err)
    }

    // Trigger cancellation notification
    try {
      const formattedTime = formatPHTFull(cancelled.startTime)
      if (userId === cancelled.patientId) {
        // Patient cancelled -> Notify doctor
        const doctorUserId = cancelled.doctor?.user?.id
        if (doctorUserId) {
          await this.notifications.createNotification(
            doctorUserId,
            "APPOINTMENT_CANCELLED",
            "Appointment Cancelled by Patient",
            `Patient ${cancelled.patient?.name ?? "Someone"} has cancelled the appointment scheduled for ${formattedTime}.`,
          )
        }
      } else {
        // Doctor or admin cancelled -> Notify patient
        await this.notifications.createNotification(
          cancelled.patientId,
          "APPOINTMENT_CANCELLED",
          "Appointment Cancelled",
          `Your appointment with Dr. ${cancelled.doctor?.user?.name ?? "Doctor"} scheduled for ${formattedTime} has been cancelled.`,
        )
      }
    } catch (err) {
      this.logger.error("Failed to send cancellation notifications:", err)
    }

    return cancelled
  }

  /**
   * Revoke the consultation data-sharing consent of an upcoming appointment.
   *
   * The consent authorizes ONE doctor to use the patient's information for
   * ONE consultation. Withdrawing it before the consultation starts means
   * the consultation can no longer happen, so the appointment is cancelled
   * together with the revocation (one transaction) and its pending payment
   * is closed.
   *
   * The cancellation window (F-APPT-05) does not apply here: the patient is
   * not cancelling a booking, they are withdrawing the authorization that
   * makes the booking possible.
   */
  async revokeConsultationConsent(
    appointmentId: string,
    patientId: string,
    clientIp?: string | null,
  ) {
    const { revoked, grantedVersion } = await this.prisma.transaction(
      async (tx) => {
        const appt = await tx.orm.public.Appointment.where({
          id: appointmentId,
        }).first()
        if (!appt) throw new NotFoundException("Appointment not found")
        if (appt.patientId !== patientId) {
          throw new ForbiddenException("Not your appointment")
        }
        if (
          appt.status === "COMPLETED" ||
          appt.status === "CANCELLED" ||
          appt.status === "IN_PROGRESS"
        ) {
          throw new ConflictException(
            "The consent for this appointment can no longer be revoked",
          )
        }
        if (appt.startTime.getTime() <= Date.now()) {
          throw new BadRequestException(
            "The appointment has already started — its consent can no longer be revoked",
          )
        }

        // The version the patient actually accepted (the notice may have been
        // updated since the booking).
        const granted = await tx.orm.public.ConsentLog.where((consentLog) =>
          and(
            consentLog.userId.eq(patientId),
            consentLog.appointmentId.eq(appointmentId),
            consentLog.consentType.eq(CONSULTATION_DATA_SHARING_CONSENT_TYPE),
            consentLog.granted.eq(true),
          ),
        )
          .orderBy((consentLog) => consentLog.createdAt.desc())
          .first()

        await tx.orm.public.ConsentLog.create({
          userId: patientId,
          consentType: CONSULTATION_DATA_SHARING_CONSENT_TYPE,
          granted: false,
          appointmentId,
          policyVersion:
            granted?.policyVersion ?? CONSULTATION_DATA_SHARING_NOTICE_VERSION,
          ipAddress: clientIp ?? null,
        })

        // The appointment is cancelled, so the remote-consultation
        // acknowledgement for it cannot stand either — record the withdrawal
        // rather than leave a live consent behind.
        const remoteGranted = await tx.orm.public.ConsentLog.where(
          (consentLog) =>
            and(
              consentLog.userId.eq(patientId),
              consentLog.appointmentId.eq(appointmentId),
              consentLog.consentType.eq(REMOTE_CONSULTATION_CONSENT_TYPE),
              consentLog.granted.eq(true),
            ),
        )
          .orderBy((consentLog) => consentLog.createdAt.desc())
          .first()

        await tx.orm.public.ConsentLog.create({
          userId: patientId,
          consentType: REMOTE_CONSULTATION_CONSENT_TYPE,
          granted: false,
          appointmentId,
          policyVersion:
            remoteGranted?.policyVersion ?? REMOTE_CONSULTATION_NOTICE_VERSION,
          ipAddress: clientIp ?? null,
        })

        const revoked = await tx.orm.public.Appointment.where({
          id: appointmentId,
        })
          .include("patient", (patient) =>
            patient.select("id", "name", "email", "image"),
          )
          .include("doctor", (doctor) =>
            doctor
              .select("id", "specialty", "pricePerVisit", "clinicAddress")
              .include("user", (user) =>
                user.select("id", "name", "email", "image"),
              ),
          )
          .updateFirst({ status: "CANCELLED" })
        if (!revoked) throw new NotFoundException("Appointment not found")

        return { revoked, grantedVersion: granted?.policyVersion ?? null }
      },
    )

    // A revoked consent must not leave a payable appointment behind.
    try {
      await this.payments.cancelPendingPayments(appointmentId)
    } catch (err) {
      this.logger.error("Failed to cancel pending payments:", err)
    }

    try {
      await this.auditLogs.createLog(
        patientId,
        "Revoked consultation data sharing consent",
        appointmentId,
        grantedVersion
          ? `Notice version: ${grantedVersion}; Appointment cancelled`
          : "Appointment cancelled",
      )
    } catch (err) {
      this.logger.error("Failed to create audit log:", err)
    }

    try {
      const revokedDoctorUserId = revoked.doctor?.user?.id
      if (revokedDoctorUserId) {
        await this.notifications.createNotification(
          revokedDoctorUserId,
          "APPOINTMENT_CANCELLED",
          "Appointment Cancelled by Patient",
          `Patient ${revoked.patient?.name ?? "Someone"} withdrew their data-sharing consent, so the appointment scheduled for ${formatPHTFull(revoked.startTime)} was cancelled.`,
        )
      }
    } catch (err) {
      this.logger.error("Failed to send consent revocation notification:", err)
    }

    return revoked
  }

  /**
   * Reschedule an appointment (patient).
   */
  async reschedule(
    id: string,
    dto: RescheduleAppointmentDto,
    patientId: string,
  ) {
    const appt = await this.prisma.orm.public.Appointment.where({ id }).first()
    if (!appt) throw new NotFoundException("Appointment not found")
    if (appt.patientId !== patientId)
      throw new ForbiddenException("Not your appointment")

    const { start, end } = this.parseIsoTimeRange(dto.startTime, dto.endTime)
    if (start <= new Date()) {
      throw new BadRequestException(
        "Appointment start time must be in the future",
      )
    }

    const schedule = await this.prisma.orm.public.AvailabilitySchedule.where({
      id: appt.scheduleId,
    }).first()

    if (!schedule || schedule.doctorId !== appt.doctorId) {
      throw new NotFoundException("Schedule not found for this doctor")
    }

    if (!this.isWithinSchedule(schedule, start, end)) {
      throw new BadRequestException(
        "Selected appointment time is outside doctor availability",
      )
    }

    // Check new slot availability and reschedule atomically
    const rescheduled = await this.withSlotConflictTranslation(() =>
      this.prisma.transaction(async (tx) => {
        // Re-validate status inside transaction to prevent race conditions
        const current = await tx.orm.public.Appointment.where({ id }).first()
        if (
          !current ||
          current.status === "COMPLETED" ||
          current.status === "CANCELLED" ||
          current.status === "IN_PROGRESS"
        ) {
          throw new ConflictException("Cannot reschedule this appointment")
        }

        // The same patient notice window that governs cancellation applies
        // to rescheduling an appointment that is already imminent.
        this.assertPatientNoticeWindow(current.startTime, "Reschedules")

        // Re-check time-off inside the transaction (like create()) so a
        // concurrent time-off insert can't slip between the outside check and
        // this update, leaving an appointment inside a time-off window.
        const overlappingTimeOff = await tx.orm.public.TimeOff.where(
          (timeOff) =>
            and(
              timeOff.scheduleId.eq(schedule.id),
              timeOff.startDate.lt(end),
              timeOff.endDate.gt(start),
            ),
        ).first()
        if (overlappingTimeOff) {
          throw new ConflictException(
            "Doctor is unavailable during the selected time window",
          )
        }

        const conflict = await tx.orm.public.Appointment.where((appointment) =>
          and(
            appointment.doctorId.eq(appt.doctorId),
            appointment.status.in(["BOOKED", "CONFIRMED", "IN_PROGRESS"]),
            appointment.id.neq(id),
            appointment.startTime.lt(end),
            appointment.endTime.gt(start),
          ),
        ).first()
        if (conflict) {
          throw new ConflictException({
            code: ERROR_CODES.SLOT_UNAVAILABLE,
            message: "This time slot is already booked",
          })
        }

        const updated = await tx.orm.public.Appointment.where({ id })
          .include("patient", (patient) =>
            patient.select("id", "name", "email", "image"),
          )
          .include("doctor", (doctor) =>
            doctor
              .select("id", "specialty", "pricePerVisit", "clinicAddress")
              .include("user", (user) =>
                user.select("id", "name", "email", "image"),
              ),
          )
          .updateFirst({
            startTime: start,
            endTime: end,
            status: "BOOKED",
            // New time → allow a fresh reminder for the rescheduled slot.
            reminderSentAt: null,
          })
        if (!updated) throw new NotFoundException("Appointment not found")
        return updated
      }),
    )

    // Audit log (best-effort)
    try {
      await this.auditLogs.createLog(
        patientId,
        "Rescheduled appointment",
        id,
        `New: ${dto.startTime}`,
      )
    } catch (err) {
      this.logger.error("Failed to create audit log:", err)
    }

    // Trigger reschedule notification to the doctor
    try {
      const formattedTime = formatPHTFull(rescheduled.startTime)
      const rescheduledDoctorUserId = rescheduled.doctor?.user?.id
      if (rescheduledDoctorUserId) {
        await this.notifications.createNotification(
          rescheduledDoctorUserId,
          "SCHEDULE_UPDATED",
          "Appointment Rescheduled",
          `Patient ${rescheduled.patient?.name ?? "Someone"} has rescheduled their appointment. New slot: ${formattedTime}.`,
        )
      }
    } catch (err) {
      this.logger.error("Failed to send reschedule notification:", err)
    }

    return rescheduled
  }

  /**
   * Send reminders for appointments happening in the next 24 hours.
   * Runs every hour to catch newly booked appointments.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async sendUpcomingReminders() {
    const lockKey = "jobs:appointment-reminders"
    const lockToken = await this.redis.tryAcquireLock(lockKey, 55 * 60 * 1000)
    if (!lockToken) {
      this.logger.debug(
        "Skipping appointment reminders; another worker owns the lock",
      )
      return { sent: 0, total: 0 }
    }

    try {
      const now = new Date()
      const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000)

      const upcoming = await this.prisma.orm.public.Appointment.where(
        (appointment) =>
          and(
            appointment.status.in(["BOOKED", "CONFIRMED"]),
            appointment.startTime.gte(now),
            appointment.startTime.lte(tomorrow),
            // Only appointments that haven't been reminded yet — the cron runs
            // hourly and without this every appointment inside the 24h window
            // would be re-notified every hour.
            appointment.reminderSentAt.isNull(),
          ),
      )
        .include("patient", (patient) =>
          patient.select("id", "name", "email", "image"),
        )
        .include("doctor", (doctor) =>
          doctor
            .select("id", "specialty", "pricePerVisit", "clinicAddress")
            .include("user", (user) =>
              user.select("id", "name", "email", "image"),
            ),
        )
        .all()

      let sent = 0
      for (const appt of upcoming) {
        try {
          const doctorUser = appt.doctor?.user
          const patient = appt.patient
          if (!doctorUser || !patient) continue
          const formattedTime = formatPHTFull(appt.startTime)
          const doctorName = doctorUser.name ?? "Doctor"
          const patientName = patient.name ?? "Patient"

          // Each recipient is notified independently — a failure on one side
          // must not block the other or prevent marking the reminder as sent.
          // Otherwise the hourly cron re-notifies every hour and the first
          // recipient receives duplicate reminders.
          try {
            await this.notifications.createNotification(
              appt.patientId,
              "APPOINTMENT_REMINDER",
              "Upcoming Appointment Reminder",
              `Your consultation with Dr. ${doctorName} is scheduled for ${formattedTime}.`,
            )
          } catch (err) {
            this.logger.error(
              `Failed to notify patient ${appt.patientId} (${appt.id}):`,
              err,
            )
          }

          try {
            await this.notifications.createNotification(
              doctorUser.id,
              "APPOINTMENT_REMINDER",
              "Upcoming Appointment Reminder",
              `You have a consultation with ${patientName} scheduled for ${formattedTime}.`,
            )
          } catch (err) {
            this.logger.error(
              `Failed to notify doctor ${doctorUser.id} (${appt.id}):`,
              err,
            )
          }

          // Mark reminded regardless of in-app notification success — the
          // hourly cron then skips this appointment instead of re-notifying.
          await this.prisma.orm.public.Appointment.where({
            id: appt.id,
          }).updateFirst({ reminderSentAt: now })

          // Email reminders (best-effort)
          const patientEmail = patient.email
          const doctorEmail = doctorUser.email
          if (patientEmail) {
            this.email
              .sendAppointmentReminder(
                patientEmail,
                patient.name ?? "Patient",
                `Dr. ${doctorName}`,
                formattedTime,
              )
              .catch((e) =>
                this.logger.error(
                  `Failed to email patient reminder: ${e instanceof Error ? e.message : String(e)}`,
                ),
              )
          }
          if (doctorEmail) {
            this.email
              .sendAppointmentReminder(
                doctorEmail,
                doctorName,
                patientName,
                formattedTime,
              )
              .catch((e) =>
                this.logger.error(
                  `Failed to email doctor reminder: ${e instanceof Error ? e.message : String(e)}`,
                ),
              )
          }

          sent++
        } catch (err) {
          this.logger.error(
            `Failed to send reminder for appointment ${appt.id}:`,
            err,
          )
        }
      }

      return { sent, total: upcoming.length }
    } finally {
      await this.redis.releaseLock(lockKey, lockToken)
    }
  }
}
