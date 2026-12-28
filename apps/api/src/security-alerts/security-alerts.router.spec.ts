import type { Mock } from "vitest"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { SecurityAlertsRouter } from "./security-alerts.router"
import { SecurityAlertsService } from "./security-alerts.service"

describe("SecurityAlertsRouter", () => {
  let router: SecurityAlertsRouter
  let service: {
    getAlerts: Mock
    markAsRead: Mock
  }

  const ctx = {
    user: { id: "user-1", role: "PATIENT" },
  } as unknown as AuthedTrpcContext

  beforeEach(() => {
    service = {
      getAlerts: vi.fn().mockResolvedValue([]),
      markAsRead: vi.fn().mockResolvedValue({ success: true }),
    }
    router = new SecurityAlertsRouter(
      service as unknown as SecurityAlertsService,
    )
  })

  it("list delegates with the signed-in user id", async () => {
    await expect(router.list(ctx)).resolves.toEqual([])
    expect(service.getAlerts).toHaveBeenCalledWith("user-1")
  })

  it("markAllRead delegates with the signed-in user id", async () => {
    await expect(router.markAllRead(ctx)).resolves.toEqual({ success: true })
    expect(service.markAsRead).toHaveBeenCalledWith("user-1")
  })
})
