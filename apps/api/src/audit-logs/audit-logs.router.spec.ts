import type { Mock } from "vitest"
import { AuditLogsRouter } from "./audit-logs.router"
import { AuditLogsService } from "./audit-logs.service"

describe("AuditLogsRouter", () => {
  let router: AuditLogsRouter
  let service: { getLogs: Mock }

  beforeEach(() => {
    service = { getLogs: vi.fn().mockResolvedValue({ items: [] }) }
    router = new AuditLogsRouter(service as unknown as AuditLogsService)
  })

  it("defaults to 50 limit / 0 offset", async () => {
    await router.list({})
    expect(service.getLogs).toHaveBeenCalledWith(50, 0, {
      search: undefined,
      from: undefined,
      to: undefined,
    })
  })

  it("passes the pagination through", async () => {
    await router.list({ limit: 100, offset: 20 })
    expect(service.getLogs).toHaveBeenCalledWith(100, 20, {
      search: undefined,
      from: undefined,
      to: undefined,
    })
  })

  it("keeps the offset when the limit is omitted", async () => {
    await router.list({ offset: 5 })
    expect(service.getLogs).toHaveBeenCalledWith(50, 5, {
      search: undefined,
      from: undefined,
      to: undefined,
    })
  })

  it("passes the search and PHT date range through", async () => {
    await router.list({
      search: "ban",
      from: "2026-11-01",
      to: "2026-11-30",
    })
    expect(service.getLogs).toHaveBeenCalledWith(50, 0, {
      search: "ban",
      from: "2026-11-01",
      to: "2026-11-30",
    })
  })
})
