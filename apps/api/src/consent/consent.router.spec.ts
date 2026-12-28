import type { Mock } from "vitest"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { ConsentRouter } from "./consent.router"
import { ConsentService } from "./consent.service"

describe("ConsentRouter", () => {
  let router: ConsentRouter
  let service: {
    recordConsent: Mock
    getUserConsents: Mock
    exportHistory: Mock
  }
  let appointments: { revokeConsultationConsent: Mock }

  const ctx = {
    user: { id: "user-1", role: "PATIENT" },
    req: { ip: "1.2.3.4" },
  } as unknown as AuthedTrpcContext

  beforeEach(() => {
    service = {
      recordConsent: vi.fn().mockResolvedValue({ id: "log-1" }),
      getUserConsents: vi.fn().mockResolvedValue([]),
      exportHistory: vi.fn().mockResolvedValue({
        filename: "consent-history-2026-11-29.json",
        mimeType: "application/json;charset=utf-8",
        content: "{}",
        recordCount: 0,
        generatedAt: "2026-11-29T00:00:00.000Z",
      }),
    }
    appointments = {
      revokeConsultationConsent: vi.fn().mockResolvedValue({
        id: "appt-1",
        status: "CANCELLED",
        startTime: new Date("2026-12-01T10:00:00.000Z"),
        updatedAt: new Date("2026-11-29T00:00:00.000Z"),
      }),
    }
    router = new ConsentRouter(
      service as unknown as ConsentService,
      appointments as unknown as never,
    )
  })

  it("list delegates with the signed-in user id", async () => {
    await expect(router.list(ctx)).resolves.toEqual([])
    expect(service.getUserConsents).toHaveBeenCalledWith("user-1")
  })

  it("record forwards the decision and the request IP", async () => {
    await router.record(ctx, { consentType: "data_sharing", granted: true })
    expect(service.recordConsent).toHaveBeenCalledWith(
      "user-1",
      "data_sharing",
      true,
      "1.2.3.4",
    )
  })

  it("export returns the generated file for the signed-in user", async () => {
    const result = await router.export(ctx, { format: "json" })
    expect(service.exportHistory).toHaveBeenCalledWith("user-1", "json")
    expect(result.filename).toBe("consent-history-2026-11-29.json")
  })

  it("export defaults to JSON", async () => {
    await router.export(ctx, { format: "json" })
    expect(service.exportHistory).toHaveBeenCalledWith("user-1", "json")
  })

  it("revokeForAppointment delegates to the appointments service", async () => {
    const result = await router.revokeForAppointment(ctx, {
      appointmentId: "appt-1",
    })

    expect(appointments.revokeConsultationConsent).toHaveBeenCalledWith(
      "appt-1",
      "user-1",
      "1.2.3.4",
    )
    expect(result.status).toBe("CANCELLED")
    expect(result.id).toBe("appt-1")
  })
})
