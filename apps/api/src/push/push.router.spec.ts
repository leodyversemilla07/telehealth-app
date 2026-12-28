import type { Mock } from "vitest"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { PushRouter } from "./push.router"
import { PushService } from "./push.service"

describe("PushRouter", () => {
  let router: PushRouter
  let service: {
    getVapidPublicKey: Mock
    subscribe: Mock
    unsubscribe: Mock
  }

  const ctx = {
    user: { id: "user-1", role: "PATIENT" },
  } as unknown as AuthedTrpcContext

  const subscription = {
    endpoint: "https://push.example/endpoint",
    keys: { p256dh: "key", auth: "auth" },
  }

  beforeEach(() => {
    service = {
      getVapidPublicKey: vi.fn().mockReturnValue("public-key"),
      subscribe: vi.fn().mockResolvedValue({ id: "sub-1" }),
      unsubscribe: vi.fn().mockResolvedValue({ success: true }),
    }
    router = new PushRouter(service as unknown as PushService)
  })

  it("vapidPublicKey returns the configured key", () => {
    expect(router.vapidPublicKey()).toEqual({ publicKey: "public-key" })
  })

  it("subscribe forwards the subscription", async () => {
    await router.subscribe(ctx, subscription)
    expect(service.subscribe).toHaveBeenCalledWith("user-1", subscription)
  })

  it("unsubscribe forwards the endpoint", async () => {
    await router.unsubscribe(ctx, { endpoint: subscription.endpoint })
    expect(service.unsubscribe).toHaveBeenCalledWith(
      "user-1",
      subscription.endpoint,
    )
  })
})
