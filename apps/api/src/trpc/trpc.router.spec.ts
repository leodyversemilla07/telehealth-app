import { type INestApplication } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import { AppRouterHost } from "nestjs-trpc"

// better-auth ships ESM-only (`.mjs`) and jest runs CJS — this is a router
// wiring test, not an auth-session test, so stub the auth package boundary:
// auth.ts calls createAuth(deps) at import (returning a stub auth object) and
// TrpcContext.create() calls auth.api.getSession only per-request.
jest.mock("@telehealth/auth", () => ({
  createAuth: jest.fn(() => ({ api: { getSession: jest.fn() } })),
}))

import { AdminRouter } from "../admin/admin.router"
import { AdminService } from "../admin/admin.service"
import { AppointmentsRouter } from "../appointments/appointments.router"
import { AppointmentsService } from "../appointments/appointments.service"
import { AuditLogsRouter } from "../audit-logs/audit-logs.router"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { AvailabilityRouter } from "../availability/availability.router"
import { AvailabilityService } from "../availability/availability.service"
import { ChatRouter } from "../chat/chat.router"
import { ChatService } from "../chat/chat.service"
import { ConsentRouter } from "../consent/consent.router"
import { ConsentService } from "../consent/consent.service"
import { DoctorsRouter } from "../doctors/doctors.router"
import { DoctorsService } from "../doctors/doctors.service"
import { DocumentsRouter } from "../documents/documents.router"
import { DocumentsService } from "../documents/documents.service"
import { NotificationsRouter } from "../notifications/notifications.router"
import { NotificationsService } from "../notifications/notifications.service"
import { PatientsRouter } from "../patients/patients.router"
import { PatientsService } from "../patients/patients.service"
import { PaymentsRouter } from "../payments/payments.router"
import { PaymentsService } from "../payments/payments.service"
import { PushRouter } from "../push/push.router"
import { PushService } from "../push/push.service"
import { RecommendationsRouter } from "../recommendations/recommendations.router"
import { RecommendationsService } from "../recommendations/recommendations.service"
import { RecordsRouter } from "../records/records.router"
import { RecordsService } from "../records/records.service"
import { ReviewsRouter } from "../reviews/reviews.router"
import { ReviewsService } from "../reviews/reviews.service"
import { SecurityAlertsRouter } from "../security-alerts/security-alerts.router"
import { SecurityAlertsService } from "../security-alerts/security-alerts.service"
import { UsersRouter } from "../users/users.router"
import { UsersService } from "../users/users.service"
import type { BaseTrpcContext } from "./context.types"
import { TrpcModule } from "./trpc.module"

/**
 * Runtime tRPC shapes, inspected structurally so this test depends only on
 * the stable v11 procedure plumbing (`_def.type`, `_def.meta`, `_def.inputs`)
 * rather than generated router types. The page uses these exact shapes to
 * wire the client, so pinning them here replaces the manual curl probes.
 */
type ProcShape = {
  _def: {
    type: "query" | "mutation"
    meta?: { roles?: string[] }
    inputs: Array<{ parse: (input: unknown) => unknown }>
  }
}
type RouterShape = {
  /** appRouter._def.record flattens nested routers into name → proc maps. */
  _def: { record: Record<string, Record<string, ProcShape>> }
}

const doctorCtx: BaseTrpcContext = {
  session: {
    user: { id: "doctor-1", name: "Dr A", email: "dr@x.com", role: "DOCTOR" },
    session: { id: "sess-1", expiresAt: new Date() },
  },
}
const patientCtx: BaseTrpcContext = {
  session: {
    user: { id: "patient-1", name: "P", email: "p@x.com", role: "PATIENT" },
    session: { id: "sess-2", expiresAt: new Date() },
  },
}

describe("tRPC AppRouter wiring", () => {
  let app: INestApplication
  // Un-typed appRouter (tRPC AnyRouter) so structural wiring assertions below
  // can poke at the runtime procedure plumbing + createCaller freely.
  // biome-ignore lint/suspicious/noExplicitAny: intentional untyped router handle
  let appRouter: any
  const listed = [
    {
      id: "doctor-1",
      specialty: "General Practitioner",
      user: { id: "doctor-1", name: "Dr A", email: "dr@x.com" },
    },
  ]

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [TrpcModule],
      providers: [
        // Routers are discovered by scanning module providers for the @Router
        // decorator — provide them directly and stub each service so no DB is
        // touched (this test pins wiring + guards, not data).
        DoctorsRouter,
        AppointmentsRouter,
        AvailabilityRouter,
        RecordsRouter,
        DocumentsRouter,
        NotificationsRouter,
        PatientsRouter,
        ReviewsRouter,
        AdminRouter,
        AuditLogsRouter,
        ChatRouter,
        ConsentRouter,
        PaymentsRouter,
        PushRouter,
        RecommendationsRouter,
        SecurityAlertsRouter,
        UsersRouter,
        {
          provide: DoctorsService,
          useValue: {
            findApproved: jest.fn().mockResolvedValue(listed),
            findById: jest.fn(),
            findByUserId: jest.fn(),
            register: jest.fn(),
            updateProfile: jest.fn(),
          },
        },
        {
          provide: AppointmentsService,
          useValue: {
            revokeConsultationConsent: jest
              .fn()
              .mockResolvedValue({ id: "apt-1", status: "CANCELLED" }),
          },
        },
        { provide: AvailabilityService, useValue: {} },
        {
          provide: RecordsService,
          useValue: {
            getPatientRecords: jest.fn().mockResolvedValue({
              items: [],
              total: 0,
              limit: 20,
              offset: 0,
            }),
            getPatientPrescriptions: jest.fn(),
            createConsultation: jest.fn(),
            getConsultationByAppointment: jest.fn(),
            getDoctorPatients: jest.fn(),
            getPatientRecordsForDoctor: jest.fn(),
          },
        },
        { provide: DocumentsService, useValue: {} },
        { provide: NotificationsService, useValue: {} },
        { provide: ReviewsService, useValue: {} },
        {
          provide: PatientsService,
          useValue: {
            findByUserId: jest.fn(),
            updateProfile: jest.fn(),
          },
        },
        { provide: AdminService, useValue: {} },
        { provide: AuditLogsService, useValue: {} },
        { provide: ChatService, useValue: {} },
        { provide: ConsentService, useValue: {} },
        {
          provide: PaymentsService,
          useValue: {
            createCheckout: jest.fn(),
            findMyPayments: jest.fn().mockResolvedValue([]),
            findOne: jest.fn(),
            list: jest.fn().mockResolvedValue([]),
            refund: jest.fn(),
            reconcile: jest.fn(),
            confirmPayment: jest.fn(),
            listProviders: jest.fn().mockReturnValue([]),
            getActiveProvider: jest.fn().mockReturnValue({ id: "mock" }),
            activeCapabilities: { manualConfirmation: true },
          },
        },
        { provide: PushService, useValue: {} },
        { provide: RecommendationsService, useValue: {} },
        { provide: SecurityAlertsService, useValue: {} },
        { provide: UsersService, useValue: {} },
      ],
    }).compile()

    app = moduleFixture.createNestApplication()
    app.useLogger(false)
    await app.init()
    appRouter = app.get(AppRouterHost).appRouter
  })

  afterAll(async () => {
    await app.close()
  })

  /** Nested-procedure accessor for a leaf procedure at a router.path. */
  function procedure(routerName: string, procName: string): ProcShape {
    const record = (appRouter as unknown as RouterShape)._def.record
    return record[routerName][procName]
  }
  function routerNames(): string[] {
    return Object.keys((appRouter as unknown as RouterShape)._def.record).sort()
  }
  function procedureNames(routerName: string): string[] {
    const record = (appRouter as unknown as RouterShape)._def.record
    return Object.keys(record[routerName]).sort()
  }

  it("registers every feature router", () => {
    expect(routerNames()).toEqual(
      [
        "admin",
        "appointments",
        "auditLogs",
        "availability",
        "chat",
        "consent",
        "doctors",
        "documents",
        "notifications",
        "patients",
        "payments",
        "push",
        "records",
        "recommendations",
        "reviews",
        "securityAlerts",
        "users",
      ].sort(),
    )
  })

  it("registers the full procedure set per router", () => {
    expect(procedureNames("doctors")).toEqual(
      ["byId", "list", "myProfile", "register", "updateMyProfile"].sort(),
    )
    expect(procedureNames("appointments")).toEqual(
      [
        "cancel",
        "create",
        "findHistory",
        "findMine",
        "findOne",
        "findUpcoming",
        "reschedule",
        "sendReminders",
        "updateStatus",
      ].sort(),
    )
    expect(procedureNames("availability")).toEqual(
      [
        "addTimeOff",
        "deleteTimeOff",
        "getAvailableSlots",
        "getMyAvailability",
        "getSchedule",
        "getTimeOff",
        "setAvailability",
      ].sort(),
    )
    expect(procedureNames("records")).toEqual(
      [
        "byAppointment",
        "create",
        "doctorPatientRecords",
        "doctorPatients",
        "myPrescriptions",
        "myRecords",
      ].sort(),
    )
    expect(procedureNames("documents")).toEqual(
      ["byAppointment", "mine"].sort(),
    )
    expect(procedureNames("admin")).toEqual(
      [
        "approveDoctor",
        "banUser",
        "dashboard",
        "getUser",
        "listAllDoctors",
        "listUsers",
        "rejectDoctor",
        "reports",
        "setRole",
        "unbanUser",
        "unverifyDoctor",
        "updateUser",
        "verifyDoctor",
      ].sort(),
    )
    expect(procedureNames("auditLogs")).toEqual(["list"])
    expect(procedureNames("chat")).toEqual(
      [
        "conversations",
        "conversation",
        "contacts",
        "markAsRead",
        "send",
        "unreadCount",
      ].sort(),
    )
    expect(procedureNames("consent")).toEqual(
      ["export", "list", "record", "revokeForAppointment"].sort(),
    )
    expect(procedureNames("payments")).toEqual(
      [
        "activeProvider",
        "byId",
        "confirm",
        "createCheckout",
        "list",
        "myPayments",
        "providers",
        "reconcile",
        "refund",
      ].sort(),
    )
    expect(procedureNames("push")).toEqual(
      ["subscribe", "unsubscribe", "vapidPublicKey"].sort(),
    )
    expect(procedureNames("recommendations")).toEqual(
      ["checkSymptoms", "recommend"].sort(),
    )
    expect(procedureNames("securityAlerts")).toEqual(
      ["list", "markAllRead"].sort(),
    )
    expect(procedureNames("users")).toEqual(
      [
        "deleteAccount",
        "me",
        "revokeOtherSessions",
        "revokeSession",
        "sessions",
        "updateMe",
      ].sort(),
    )
    expect(procedureNames("patients")).toEqual(["me", "updateMe"].sort())
    expect(procedureNames("notifications")).toEqual(
      [
        "list",
        "markAllRead",
        "markAsRead",
        "preferences",
        "unreadCount",
        "updatePreferences",
      ].sort(),
    )
    expect(procedureNames("reviews")).toEqual(
      ["byDoctor", "create", "hasReviewed", "myReviews"].sort(),
    )
  })

  it("marks the right procedures as mutations vs queries", () => {
    expect(procedure("appointments", "create")._def.type).toBe("mutation")
    expect(procedure("records", "create")._def.type).toBe("mutation")
    expect(procedure("doctors", "register")._def.type).toBe("mutation")
    expect(procedure("records", "byAppointment")._def.type).toBe("query")
    expect(procedure("doctors", "list")._def.type).toBe("query")
  })

  it("pins role guards on procedures (roles meta)", () => {
    expect(procedure("records", "myRecords")._def.meta?.roles).toEqual([
      "PATIENT",
    ])
    expect(procedure("records", "doctorPatients")._def.meta?.roles).toEqual([
      "DOCTOR",
    ])
    expect(
      procedure("records", "doctorPatientRecords")._def.meta?.roles,
    ).toEqual(["DOCTOR"])
    expect(procedure("doctors", "register")._def.meta?.roles).toEqual([
      "PATIENT",
      "DOCTOR",
    ])
    expect(procedure("doctors", "myProfile")._def.meta?.roles).toEqual([
      "DOCTOR",
    ])
    // Public / auth-only procedures are unguarded by role
    expect(procedure("doctors", "list")._def.meta?.roles).toBeUndefined()
    expect(
      procedure("documents", "byAppointment")._def.meta?.roles,
    ).toBeUndefined()
  })

  // Regression pin for the input name-collision: appointments take `{id}`,
  // records/documents take `{appointmentId}`. In the generated AppRouter these
  // MUST stay distinct — a shared name would silently swap input shapes.
  it("keeps appointments `{id}` input distinct from records/documents `{appointmentId}`", () => {
    const findOne = procedure("appointments", "findOne")
    expect(findOne._def.inputs.length).toBeGreaterThan(0)
    expect(() => findOne._def.inputs[0].parse({ id: "a" })).not.toThrow()
    expect(() => findOne._def.inputs[0].parse({ appointmentId: "a" })).toThrow()

    const recordByAppt = procedure("records", "byAppointment")
    expect(() =>
      recordByAppt._def.inputs[0].parse({ appointmentId: "a" }),
    ).not.toThrow()
    expect(() => recordByAppt._def.inputs[0].parse({ id: "a" })).toThrow()

    const docByAppt = procedure("documents", "byAppointment")
    expect(() =>
      docByAppt._def.inputs[0].parse({ appointmentId: "a" }),
    ).not.toThrow()
  })

  it("pins doctors.register optional fields (nullable optionals after form null-normalization)", () => {
    const register = procedure("doctors", "register")
    expect(() =>
      register._def.inputs[0].parse({
        specialty: "GP",
        prcLicenseNumber: "123",
        prcLicenseExpiry: "2025-01-01",
        pricePerVisit: null,
        clinicAddress: null,
      }),
    ).not.toThrow()
    expect(() =>
      register._def.inputs[0].parse({ pricePerVisit: "12.345" }),
    ).toThrow()
  })

  it("runs the public doctors.list through the caller and returns service data", async () => {
    const caller = appRouter.createCaller({ session: null })
    await expect(caller.doctors.list({})).resolves.toEqual(listed)
  })

  it("rejects anonymous calls to auth-required procedures", async () => {
    const caller = appRouter.createCaller({ session: null })
    await expect(
      caller.records.byAppointment({ appointmentId: "a" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" })
    await expect(
      caller.documents.byAppointment({ appointmentId: "a" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" })
  })

  it("enforces role guards through the caller", async () => {
    // A DOCTOR must not read patient-owned records
    await expect(
      appRouter.createCaller(doctorCtx).records.myRecords({}),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })

    // A PATIENT may read their own records (service stubbed)
    await expect(
      appRouter.createCaller(patientCtx).records.myRecords({}),
    ).resolves.toEqual({ items: [], total: 0, limit: 20, offset: 0 })
  })
})
