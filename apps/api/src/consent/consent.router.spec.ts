import type { AuthedTrpcContext } from "../trpc/context.types"
import { ConsentRouter } from "./consent.router"
import { ConsentService } from "./consent.service"

describe("ConsentRouter", () => {
  let router: ConsentRouter
  let service: { recordConsent: jest.Mock; getUserConsents: jest.Mock }

  const ctx = {
    user: { id: "user-1", role: "PATIENT" },
    req: { ip: "1.2.3.4" },
  } as unknown as AuthedTrpcContext

  beforeEach(() => {
    service = {
      recordConsent: jest.fn().mockResolvedValue({ id: "log-1" }),
      getUserConsents: jest.fn().mockResolvedValue([]),
    }
    router = new ConsentRouter(service as unknown as ConsentService)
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
})
