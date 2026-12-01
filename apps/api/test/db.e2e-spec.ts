import { afterAll, beforeAll, describe, expect, it } from "@jest/globals"
import type { INestApplication } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import type { PrismaClient } from "@telehealth/db"
import {
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import { AppRouterHost } from "nestjs-trpc"
import request from "supertest"
import type { App } from "supertest/types"
import { mockGetSession } from "./mocks/telehealth-auth"

/**
 * FULL-STACK e2e against a REAL Postgres (local or CI service): real
 * PrismaClient → real queries → real schema. The only mocked
 * layer is better-auth (ESM-only under jest) — sessions are injected through
 * the guard so the app's own services/REST surface run against the database
 * for real.
 *
 * DATABASE_URL is forced here (never borrowed from the workspace .env, which
 * points at the dev database): CI sets TELEHEALTH_E2E_DB_URL to its postgres
 * service URL; locally Postgres is expected on :5432 by default.
 * These env lines MUST run before the first import of @telehealth/db, so the
 * prisma singleton is built with the typed URLs (dynamic imports below).
 */
process.env.TELEHEALTH_E2E_DB_URL ??=
  "postgresql://telehealth:telehealth_dev@localhost:5432/telehealth?schema=public"
process.env.DATABASE_URL = process.env.TELEHEALTH_E2E_DB_URL
process.env.BETTER_AUTH_SECRET ??=
  "test-secret-0123456789abcdef0123456789abcdef"
process.env.BETTER_AUTH_URL ??= "http://localhost:3001"
process.env.API_URL ??= "http://localhost:3001"

describe("API (e2e) — full AppModule, real Postgres", () => {
  let app: INestApplication<App>
  let prisma: PrismaClient
  let patientUserId: string
  let doctorUserId: string
  let doctorProfileId: string
  let scheduleId: string

  beforeAll(async () => {
    const { prisma: db } = await import("@telehealth/db")
    prisma = db

    // Fresh rows for this run; truncate what the previous run left behind.
    await prisma.notification.deleteMany()
    await prisma.user.deleteMany()

    await prisma.user.create({
      data: {
        email: "admin@e2e.ph",
        name: "E2E Admin",
        role: "ADMIN",
        emailVerified: true,
      },
    })
    await prisma.user.create({
      data: {
        email: "patient@e2e.ph",
        name: "E2E Patient",
        role: "PATIENT",
        emailVerified: true,
      },
    })
    const patient = await prisma.user.findUniqueOrThrow({
      where: { email: "patient@e2e.ph" },
    })
    patientUserId = patient.id
    await prisma.patientProfile.create({ data: { userId: patientUserId } })

    await prisma.user.create({
      data: {
        email: "doctor@e2e.ph",
        name: "Dr. E2E Onesimo",
        role: "DOCTOR",
        emailVerified: true,
      },
    })
    const doctor = await prisma.user.findUniqueOrThrow({
      where: { email: "doctor@e2e.ph" },
    })
    doctorUserId = doctor.id
    const doctorProfile = await prisma.doctorProfile.create({
      data: {
        userId: doctorUserId,
        specialty: "General Practice",
        prcLicenseNumber: "E2E-0001",
        prcLicenseExpiry: new Date("2030-12-31"),
        pricePerVisit: 5000,
        isApproved: true,
        isVerified: true,
      },
    })
    doctorProfileId = doctorProfile.id
    const schedule = await prisma.availabilitySchedule.create({
      data: {
        doctorId: doctorProfileId,
        monday: JSON.stringify(["00:00-24:00"]),
        tuesday: JSON.stringify(["00:00-24:00"]),
        wednesday: JSON.stringify(["00:00-24:00"]),
        thursday: JSON.stringify(["00:00-24:00"]),
        friday: JSON.stringify(["00:00-24:00"]),
        saturday: JSON.stringify(["00:00-24:00"]),
        sunday: JSON.stringify(["00:00-24:00"]),
        slotDuration: 60,
      },
    })
    scheduleId = schedule.id

    await prisma.notification.create({
      data: {
        userId: patientUserId,
        type: "APPOINTMENT_REMINDER",
        title: "Consultation tomorrow",
        body: "Dr. Santos at 09:00",
      },
    })

    const { AppModule } = await import("../src/app.module")
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile()

    app = moduleFixture.createNestApplication({ bodyParser: false })
    await app.init()
  })

  afterAll(async () => {
    await app?.close()
    await prisma.notification.deleteMany()
    await prisma.user.deleteMany()
    await prisma.$disconnect()
  })

  it("runs the health probe against the real database (SELECT 1)", async () => {
    const res = await request(app.getHttpServer()).get("/").expect(200)

    expect(res.body).toMatchObject({ status: "ok" })
    expect(res.body.database).toMatchObject({ status: "healthy" })
  })

  it("mounts the auth handler probe", async () => {
    await request(app.getHttpServer()).get("/auth/ok").expect(200)
  })

  it("rejects unauthenticated admin requests (401)", async () => {
    mockGetSession.mockResolvedValueOnce(null)
    await request(app.getHttpServer())
      .get("/api/trpc/admin.listUsers?input=%7B%7D")
      .expect(401)
  })

  it("forbids non-admin roles on the admin area (403)", async () => {
    mockGetSession.mockResolvedValueOnce({
      user: { id: "patient-1", role: "PATIENT" },
    })
    await request(app.getHttpServer())
      .get("/api/trpc/admin.listUsers?input=%7B%7D")
      .expect(403)
  })

  it("serves the real user rows to an admin (200)", async () => {
    mockGetSession.mockResolvedValueOnce({
      // ADMIN-only procedures also require 2FA on the session.
      user: { id: "admin-1", role: "ADMIN", twoFactorEnabled: true },
    })
    const res = await request(app.getHttpServer())
      .get(
        `/api/trpc/admin.listUsers?input=${encodeURIComponent('{"limit":50}')}`,
      )
      .expect(200)

    const payload = res.body.result.data
    expect(payload.total).toBe(3)
    const emails = payload.items.map((u: { email: string }) => u.email)
    expect(emails).toContain("admin@e2e.ph")
    expect(emails).toContain("patient@e2e.ph")
    expect(emails).toContain("doctor@e2e.ph")
  })

  it("drives real notifications through the app's service", async () => {
    const { NotificationsService } = await import(
      "../src/notifications/notifications.service"
    )
    const svc = app.get(NotificationsService)
    const patient = await prisma.user.findUniqueOrThrow({
      where: { email: "patient@e2e.ph" },
    })

    const created = await prisma.notification.create({
      data: { userId: patient.id, type: "SYSTEM", title: "Second" },
    })

    const list = await svc.getNotifications(patient.id, {})
    expect(list.total).toBe(2)

    await svc.markAsRead(patient.id, created.id)
    const after = await prisma.notification.findUniqueOrThrow({
      where: { id: created.id },
    })
    expect(after.isRead).toBe(true)

    await expect(svc.markAsRead(patient.id, "missing-id")).rejects.toThrow(
      "Notification not found",
    )
  })
  it("lists chat conversations through the mapped chat_messages table", async () => {
    const startTime = new Date(Date.now() + 30 * 24 * 60 * 60_000)
    const appointment = await prisma.appointment.create({
      data: {
        patientId: patientUserId,
        doctorId: doctorProfileId,
        scheduleId,
        startTime,
        endTime: new Date(startTime.getTime() + 60 * 60_000),
      },
    })
    await prisma.chatMessage.create({
      data: {
        senderId: patientUserId,
        receiverId: doctorUserId,
        appointmentId: appointment.id,
        content: "Real database chat message",
      },
    })

    const { ChatService } = await import("../src/chat/chat.service")
    const conversations = await app
      .get(ChatService)
      .getConversations(patientUserId)

    expect(conversations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          otherUser: expect.objectContaining({ id: doctorUserId }),
          lastMessage: expect.objectContaining({
            content: "Real database chat message",
          }),
        }),
      ]),
    )
  })

  describe("appointment booking (real DB)", () => {
    const HOUR = 3_600_000
    const consultationConsent = {
      consultationDataSharingConsent: {
        granted: true,
        version: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
      },
      remoteConsultationConsent: {
        granted: true,
        version: REMOTE_CONSULTATION_NOTICE_VERSION,
      },
    }

    let routerHost: {
      appRouter: {
        createCaller: (ctx: unknown) => {
          appointments: {
            create: (input: object) => Promise<{ id: string; status: string }>
            cancel: (input: { id: string }) => Promise<{ status: string }>
            updateStatus: (input: {
              id: string
              status: string
            }) => Promise<unknown>
            reschedule: (input: {
              id: string
              startTime: string
              endTime: string
            }) => Promise<unknown>
          }
          availability: {
            setAvailability: (input: object) => Promise<unknown>
          }
          payments: {
            createCheckout: (input: { appointmentId: string }) => Promise<{
              id: string
              reference: string
              amount: number
              status: string
            }>
            confirm: (input: {
              reference: string
            }) => Promise<{ status: string; appointmentId: string }>
          }
        }
      }
    }

    beforeAll(() => {
      routerHost = app.get(AppRouterHost) as typeof routerHost
    })

    const patientCtx = () => ({
      session: {
        user: {
          id: patientUserId,
          name: "E2E Patient",
          email: "patient@e2e.ph",
          role: "PATIENT",
        },
        session: { id: "sess-patient", expiresAt: new Date(Date.now() + HOUR) },
      },
    })

    const doctorCtx = () => ({
      session: {
        user: {
          id: doctorUserId,
          name: "Dr. E2E Onesimo",
          email: "doctor@e2e.ph",
          role: "DOCTOR",
          twoFactorEnabled: true,
        },
        session: { id: "sess-doctor", expiresAt: new Date(Date.now() + HOUR) },
      },
    })

    /**
     * Deterministic slot: UTC 04:00 -> PHT 12:00-13:00, daysAhead days out.
     * PHT midday avoids the service's PHT-midnight edge (a window ending at
     * 24:00 PHT computes phtEndMinutes = 0 -> negative duration -> false).
     * jitterMin shifts the start to break 60-min alignment for rejects.
     */
    function slot(daysAhead: number, jitterMin = 0) {
      const now = new Date()
      const startMs =
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth(),
          now.getUTCDate() + daysAhead,
          4,
          0,
          0,
        ) +
        jitterMin * 60_000
      return {
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 60 * 60_000).toISOString(),
      }
    }

    /** Slot that ends exactly at PHT midnight: UTC 15:00 -> PHT 23:00-24:00. */
    function slotMidnight(daysAhead: number) {
      const now = new Date()
      const startMs = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + daysAhead,
        15,
        0,
        0,
      )
      return {
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 60 * 60_000).toISOString(),
      }
    }

    it("charges the doctor's listed price and settles the payment (real DB)", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const times = slot(30)
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...times,
        ...consultationConsent,
      })

      // The amount is derived from the doctor's price (5000 in the fixture) —
      // the client never sends one.
      const checkout = await caller.payments.createCheckout({
        appointmentId: appt.id,
      })
      expect(checkout.amount).toBe(5000)
      expect(checkout.status).toBe("PENDING")

      const row = await prisma.payment.findUniqueOrThrow({
        where: { reference: checkout.reference },
      })
      expect(row).toMatchObject({
        appointmentId: appt.id,
        patientId: patientUserId,
        currency: "PHP",
        status: "PENDING",
        provider: "mock",
      })
      // Prisma returns the DECIMAL column as a Decimal instance.
      expect(Number(row.amount)).toBe(5000)

      // The local test flow settles the payment.
      const settled = await caller.payments.confirm({
        reference: checkout.reference,
      })
      expect(settled.status).toBe("PAID")

      await expect(
        prisma.payment.findUniqueOrThrow({
          where: { reference: checkout.reference },
        }),
      ).resolves.toMatchObject({ status: "PAID" })
    })

    it("refuses a second checkout for an already paid appointment", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const times = slot(31)
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...times,
        ...consultationConsent,
      })
      const checkout = await caller.payments.createCheckout({
        appointmentId: appt.id,
      })
      await caller.payments.confirm({ reference: checkout.reference })

      await expect(
        caller.payments.createCheckout({ appointmentId: appt.id }),
      ).rejects.toThrow(/already paid/i)
    })

    it("closes the pending payment when the appointment is cancelled", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const times = slot(32)
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...times,
        ...consultationConsent,
      })
      const checkout = await caller.payments.createCheckout({
        appointmentId: appt.id,
      })

      await caller.appointments.cancel({ id: appt.id })

      await expect(
        prisma.payment.findUniqueOrThrow({
          where: { reference: checkout.reference },
        }),
      ).resolves.toMatchObject({ status: "CANCELLED" })
    })

    it("revokes the consultation consent and cancels the appointment (real DB)", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...slot(3),
        ...consultationConsent,
        reason: "Consent revocation test",
        type: "VIDEO",
      })

      const result = await caller.consent.revokeForAppointment({
        appointmentId: appt.id,
      })
      expect(result.status).toBe("CANCELLED")

      // The appointment is cancelled …
      await expect(
        prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } }),
      ).resolves.toMatchObject({ status: "CANCELLED" })

      // … and the revocation is recorded next to the original grant. Both
      // appointment-scoped consents (data sharing and remote consultation)
      // are revoked with the appointment.
      const logs = await prisma.consentLog.findMany({
        where: { appointmentId: appt.id },
        orderBy: { createdAt: "asc" },
      })
      expect(logs).toHaveLength(4)
      expect(logs[0]).toMatchObject({
        granted: true,
        consentType: "consultation_data_sharing",
        policyVersion: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
      })
      expect(logs[1]).toMatchObject({
        granted: true,
        consentType: "remote_consultation",
        policyVersion: REMOTE_CONSULTATION_NOTICE_VERSION,
      })
      expect(logs[2]).toMatchObject({
        granted: false,
        consentType: "consultation_data_sharing",
        appointmentId: appt.id,
        policyVersion: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
      })
      expect(logs[3]).toMatchObject({
        granted: false,
        consentType: "remote_consultation",
        appointmentId: appt.id,
        policyVersion: REMOTE_CONSULTATION_NOTICE_VERSION,
      })
    })

    it("refuses to revoke the consent of somebody else's appointment", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...slot(4),
        ...consultationConsent,
        reason: "Ownership test",
        type: "VIDEO",
      })

      const otherCtx = {
        session: {
          user: {
            id: "another-patient-id",
            name: "Other Patient",
            email: "other@e2e.ph",
            role: "PATIENT",
          },
          session: {
            id: "sess-other",
            expiresAt: new Date(Date.now() + HOUR),
          },
        },
      }
      const otherCaller = routerHost.appRouter.createCaller(otherCtx)

      await expect(
        otherCaller.consent.revokeForAppointment({ appointmentId: appt.id }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" })
    })

    it("exports the consent history as JSON and CSV (real DB)", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...slot(5),
        ...consultationConsent,
        reason: "Export test",
        type: "VIDEO",
      })
      await caller.consent.revokeForAppointment({ appointmentId: appt.id })

      const json = await caller.consent.export({ format: "json" })
      expect(json.mimeType).toContain("application/json")
      expect(json.recordCount).toBeGreaterThan(0)
      const parsed = JSON.parse(json.content)
      expect(parsed.records.length).toBe(json.recordCount)
      expect(
        parsed.records.some(
          (record: { appointmentId: string | null }) =>
            record.appointmentId === appt.id,
        ),
      ).toBe(true)

      const csv = await caller.consent.export({ format: "csv" })
      expect(csv.mimeType).toContain("text/csv")
      expect(csv.content.split("\n")[0]).toContain("consentType")
      expect(csv.content).toContain("consultation_data_sharing")
    })

    it("books an appointment through the tRPC router against the real DB", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...slot(2),
        ...consultationConsent,
        reason: "Annual checkup",
        type: "VIDEO",
      })

      expect(appt.status).toBe("BOOKED")
      const row = await prisma.appointment.findUniqueOrThrow({
        where: { id: appt.id },
      })
      expect(row.patientId).toBe(patientUserId)
      expect(row.doctorId).toBe(doctorProfileId)

      const consent = await prisma.consentLog.findFirstOrThrow({
        where: { appointmentId: appt.id },
      })
      expect(consent).toMatchObject({
        userId: patientUserId,
        consentType: "consultation_data_sharing",
        granted: true,
        appointmentId: appt.id,
        policyVersion: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
      })
    })

    it("rejects booking without consent and does not create an appointment", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const times = slot(9)

      await expect(
        caller.appointments.create({
          doctorId: doctorProfileId,
          scheduleId,
          ...times,
        }),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: expect.stringContaining("consent is required"),
      })

      await expect(
        prisma.appointment.count({
          where: {
            patientId: patientUserId,
            doctorId: doctorProfileId,
            startTime: new Date(times.startTime),
          },
        }),
      ).resolves.toBe(0)
    })

    it("rejects double-booking of the same slot (CONFLICT)", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const times = slot(3)
      await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...times,
        ...consultationConsent,
      })

      await expect(
        caller.appointments.create({
          doctorId: doctorProfileId,
          scheduleId,
          ...times,
          ...consultationConsent,
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" })
    })

    it("enforces partial-overlap exclusion directly in Postgres", async () => {
      const times = slot(20)
      const start = new Date(times.startTime)
      const end = new Date(times.endTime)

      await prisma.appointment.create({
        data: {
          patientId: patientUserId,
          doctorId: doctorProfileId,
          scheduleId,
          startTime: start,
          endTime: end,
          status: "BOOKED",
        },
      })

      await expect(
        prisma.appointment.create({
          data: {
            patientId: patientUserId,
            doctorId: doctorProfileId,
            scheduleId,
            startTime: new Date(start.getTime() + 30 * 60_000),
            endTime: new Date(end.getTime() + 30 * 60_000),
            status: "CONFIRMED",
          },
        }),
      ).rejects.toMatchObject({
        // Prisma's Rust engine used P2004; driver adapters use P2039.
        code: expect.stringMatching(/^(P2004|P2039)$/),
      })
    })

    it("rejects a time outside the doctor's availability", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      await expect(
        caller.appointments.create({
          doctorId: doctorProfileId,
          scheduleId,
          ...slot(4, 13), // 13 minutes past the hour -> not 60-min aligned
          ...consultationConsent,
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    })

    it("blocks booking by a non-patient role (FORBIDDEN)", async () => {
      const caller = routerHost.appRouter.createCaller(doctorCtx())
      await expect(
        caller.appointments.create({
          doctorId: doctorProfileId,
          scheduleId,
          ...slot(5),
          ...consultationConsent,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" })
    })

    it("rejects anonymous booking (UNAUTHORIZED)", async () => {
      const caller = routerHost.appRouter.createCaller({ session: null })
      await expect(
        caller.appointments.create({
          doctorId: doctorProfileId,
          scheduleId,
          ...slot(6),
          ...consultationConsent,
        }),
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" })
    })

    it("lets a patient cancel at least 24h ahead", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...slot(7), // 7 days out -> well outside the cancellation window
        ...consultationConsent,
      })

      const cancelled = await caller.appointments.cancel({ id: appt.id })
      expect(cancelled.status).toBe("CANCELLED")
      const row = await prisma.appointment.findUniqueOrThrow({
        where: { id: appt.id },
      })
      expect(row.status).toBe("CANCELLED")
    })

    it("preserves appointment-scoped consent when the appointment is rescheduled", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...slot(10),
        ...consultationConsent,
      })
      const consentBefore = await prisma.consentLog.findMany({
        where: { appointmentId: appt.id },
        orderBy: { createdAt: "asc" },
      })
      expect(consentBefore).toHaveLength(2)

      await caller.appointments.reschedule({
        id: appt.id,
        ...slot(11),
      })

      const consentAfter = await prisma.consentLog.findMany({
        where: { appointmentId: appt.id },
        orderBy: { createdAt: "asc" },
      })
      // Rescheduling changes neither consent, and adds none.
      expect(consentAfter.map((log) => log.id)).toEqual(
        consentBefore.map((log) => log.id),
      )
      expect(consentAfter[0].policyVersion).toBe(
        CONSULTATION_DATA_SHARING_NOTICE_VERSION,
      )
      expect(consentAfter[1].policyVersion).toBe(
        REMOTE_CONSULTATION_NOTICE_VERSION,
      )
      await expect(
        prisma.consentLog.count({ where: { appointmentId: appt.id } }),
      ).resolves.toBe(2)
    })

    it("blocks patient cancellation inside the 24h window", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const now = new Date()
      const start = Math.ceil(now.getTime() / HOUR) * HOUR + 2 * HOUR // ~2h out
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        startTime: new Date(start).toISOString(),
        endTime: new Date(start + 60 * 60_000).toISOString(),
        ...consultationConsent,
      })

      await expect(
        caller.appointments.cancel({ id: appt.id }),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("at least 24 hours"),
      })
    })

    it("books a slot ending exactly at PHT midnight (24:00 wrap fix)", async () => {
      const caller = routerHost.appRouter.createCaller(patientCtx())
      const appt = await caller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...slotMidnight(3), // PHT 23:00-24:00
        ...consultationConsent,
      })

      expect(appt.status).toBe("BOOKED")
      const row = await prisma.appointment.findUniqueOrThrow({
        where: { id: appt.id },
      })
      expect(row.status).toBe("BOOKED")
    })

    it("rejects a malformed schedule window at write time (valid JSON, not an array)", async () => {
      const caller = routerHost.appRouter.createCaller(doctorCtx())
      await expect(
        caller.availability.setAvailability({ monday: '"09:00-17:00"' }),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("HH:MM"),
      })
    })

    it("rejects an out-of-range window inside an otherwise valid array", async () => {
      const caller = routerHost.appRouter.createCaller(doctorCtx())
      await expect(
        caller.availability.setAvailability({
          monday: '["09:00-17:00","99:00-100:00"]',
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    })

    it("accepts a well-formed schedule update", async () => {
      const caller = routerHost.appRouter.createCaller(doctorCtx())
      await expect(
        caller.availability.setAvailability({
          monday: '["09:00-17:00"]',
          slotDuration: 30,
        }),
      ).resolves.toMatchObject({
        doctorId: doctorProfileId,
        slotDuration: 30,
      })
    })

    it("persists real notifications when a doctor confirms", async () => {
      const patientCaller = routerHost.appRouter.createCaller(patientCtx())
      const appt = await patientCaller.appointments.create({
        doctorId: doctorProfileId,
        scheduleId,
        ...slot(8),
        ...consultationConsent,
      })

      const doctorCaller = routerHost.appRouter.createCaller(doctorCtx())
      await doctorCaller.appointments.updateStatus({
        id: appt.id,
        status: "CONFIRMED",
      })

      const row = await prisma.appointment.findUniqueOrThrow({
        where: { id: appt.id },
      })
      expect(row.status).toBe("CONFIRMED")

      const notifications = await prisma.notification.findMany({
        where: { userId: patientUserId, type: "APPOINTMENT_CONFIRMATION" },
      })
      expect(notifications.length).toBeGreaterThanOrEqual(2) // booking + confirm
    })
  })

  it("anonymizes account data while retaining clinical records", async () => {
    const originalEmail = "patient@e2e.ph"
    const startTime = new Date(Date.now() + 40 * 24 * 60 * 60_000)
    const endTime = new Date(startTime.getTime() + 60 * 60_000)

    await prisma.patientProfile.update({
      where: { userId: patientUserId },
      data: {
        dob: new Date("1990-05-20T00:00:00.000Z"),
        phone: "+639171234567",
        address: "1 Patient Street, Manila",
        philhealthNumber: "12-34567890-X",
        medicalHistory: { conditions: ["asthma"] },
      },
    })
    await prisma.session.create({
      data: {
        userId: patientUserId,
        token: "deletion-session-token",
        expiresAt: new Date(Date.now() + 60 * 60_000),
      },
    })
    await prisma.account.create({
      data: {
        userId: patientUserId,
        accountId: "deletion-account",
        providerId: "credential",
        password: "hashed-password",
      },
    })
    await prisma.twoFactor.create({
      data: {
        id: "deletion-2fa",
        userId: patientUserId,
        secret: "encrypted-secret",
        backupCodes: "encrypted-backup-codes",
        verified: true,
      },
    })
    await prisma.notificationPreference.create({
      data: { userId: patientUserId },
    })
    await prisma.pushSubscription.create({
      data: {
        userId: patientUserId,
        endpoint: "https://push.example.test/deletion-endpoint",
        p256dh: "public-key",
        auth: "auth-secret",
      },
    })
    await prisma.securityAlert.create({
      data: {
        userId: patientUserId,
        title: "Prior sign-in",
        message: "A prior sign-in was recorded",
        ipAddress: "203.0.113.10",
      },
    })
    await prisma.verification.create({
      data: {
        identifier: originalEmail,
        value: "verification-code",
        expiresAt: new Date(Date.now() + 60 * 60_000),
      },
    })
    await prisma.consentLog.create({
      data: {
        userId: patientUserId,
        consentType: "data_sharing",
        granted: true,
        ipAddress: "203.0.113.11",
      },
    })

    const appointment = await prisma.appointment.create({
      data: {
        patientId: patientUserId,
        doctorId: doctorProfileId,
        scheduleId,
        startTime,
        endTime,
        status: "COMPLETED",
        reason: "Retained clinical reason",
        symptoms: "Retained clinical symptoms",
      },
    })
    const consultation = await prisma.consultation.create({
      data: {
        appointmentId: appointment.id,
        doctorNotes: "Retained doctor notes",
        diagnosis: "Retained diagnosis",
      },
    })
    await prisma.chatMessage.create({
      data: {
        senderId: patientUserId,
        receiverId: doctorUserId,
        appointmentId: appointment.id,
        content: "Message containing private identifiers",
      },
    })
    await prisma.medicalDocument.create({
      data: {
        appointmentId: appointment.id,
        patientId: patientUserId,
        uploadedById: doctorUserId,
        fileName: "patient-result-private.pdf",
        mimeType: "application/pdf",
        sizeBytes: 100,
        storageKey: "e2e/deletion-document.pdf",
      },
    })
    await prisma.review.create({
      data: {
        patientId: patientUserId,
        doctorId: doctorProfileId,
        appointmentId: appointment.id,
        rating: 5,
        comment: "Private review comment",
      },
    })
    await prisma.auditLog.create({
      data: {
        action: "Viewed own medical records",
        actorId: patientUserId,
        actorEmail: originalEmail,
        targetId: patientUserId,
        targetEmail: originalEmail,
        reason: "Original private reason",
      },
    })

    mockGetSession.mockResolvedValueOnce({
      user: { id: patientUserId, role: "PATIENT", email: originalEmail },
      session: { id: "deletion-session-token" },
    })
    await request(app.getHttpServer())
      .post("/api/trpc/users.deleteAccount")
      .set("content-type", "application/json")
      .send("{}")
      .expect(200)

    const anonymizedEmail = `deleted-${patientUserId}@invalid.telehealth`
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: patientUserId },
    })
    expect(user).toMatchObject({
      email: anonymizedEmail,
      name: null,
      firstName: null,
      lastName: null,
      mobile: null,
      image: null,
      banned: true,
      emailVerified: false,
      twoFactorEnabled: false,
      twoFactorSecret: null,
      twoFactorBackupCodes: null,
    })

    const profile = await prisma.patientProfile.findUniqueOrThrow({
      where: { userId: patientUserId },
    })
    expect(profile).toMatchObject({
      phone: null,
      address: null,
      philhealthNumber: null,
      dob: new Date("1990-05-20T00:00:00.000Z"),
      medicalHistory: { conditions: ["asthma"] },
    })

    await expect(
      prisma.session.count({ where: { userId: patientUserId } }),
    ).resolves.toBe(0)
    await expect(
      prisma.account.count({ where: { userId: patientUserId } }),
    ).resolves.toBe(0)
    await expect(
      prisma.twoFactor.count({ where: { userId: patientUserId } }),
    ).resolves.toBe(0)
    await expect(
      prisma.notificationPreference.count({ where: { userId: patientUserId } }),
    ).resolves.toBe(0)
    await expect(
      prisma.pushSubscription.count({ where: { userId: patientUserId } }),
    ).resolves.toBe(0)
    await expect(
      prisma.notification.count({ where: { userId: patientUserId } }),
    ).resolves.toBe(0)
    await expect(
      prisma.securityAlert.count({ where: { userId: patientUserId } }),
    ).resolves.toBe(0)
    await expect(
      prisma.verification.count({ where: { identifier: originalEmail } }),
    ).resolves.toBe(0)

    const consent = await prisma.consentLog.findFirstOrThrow({
      where: { userId: patientUserId },
    })
    expect(consent.ipAddress).toBeNull()

    const chat = await prisma.chatMessage.findFirstOrThrow({
      where: { appointmentId: appointment.id },
    })
    expect(chat.content).toBe("[Message removed with deleted account]")

    const document = await prisma.medicalDocument.findFirstOrThrow({
      where: { appointmentId: appointment.id },
    })
    expect(document.fileName).toBe("redacted-document")

    await expect(
      prisma.review.count({ where: { patientId: patientUserId } }),
    ).resolves.toBe(0)
    await expect(
      prisma.consultation.count({ where: { id: consultation.id } }),
    ).resolves.toBe(1)
    await expect(
      prisma.appointment.count({ where: { id: appointment.id } }),
    ).resolves.toBe(1)

    const actorAuditLogs = await prisma.auditLog.findMany({
      where: { actorId: patientUserId },
    })
    expect(actorAuditLogs.length).toBeGreaterThan(0)
    expect(
      actorAuditLogs.every((log) => log.actorEmail === anonymizedEmail),
    ).toBe(true)
    expect(
      actorAuditLogs.every((log) => log.targetEmail !== originalEmail),
    ).toBe(true)
    await expect(
      prisma.auditLog.count({
        where: { actorId: patientUserId, action: "Anonymized own account" },
      }),
    ).resolves.toBe(1)
  })
})
