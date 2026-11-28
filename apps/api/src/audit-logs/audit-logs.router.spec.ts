import { AuditLogsRouter } from "./audit-logs.router"
import { AuditLogsService } from "./audit-logs.service"

describe("AuditLogsRouter", () => {
  let router: AuditLogsRouter
  let service: { getLogs: jest.Mock }

  beforeEach(() => {
    service = { getLogs: jest.fn().mockResolvedValue({ items: [] }) }
    router = new AuditLogsRouter(service as unknown as AuditLogsService)
  })

  it("defaults to 50 limit / 0 offset", async () => {
    await router.list({})
    expect(service.getLogs).toHaveBeenCalledWith(50, 0)
  })

  it("passes the pagination through", async () => {
    await router.list({ limit: 100, offset: 20 })
    expect(service.getLogs).toHaveBeenCalledWith(100, 20)
  })

  it("keeps the offset when the limit is omitted", async () => {
    await router.list({ offset: 5 })
    expect(service.getLogs).toHaveBeenCalledWith(50, 5)
  })
})
