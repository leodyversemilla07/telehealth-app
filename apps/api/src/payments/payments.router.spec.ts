import type { Mock } from "vitest"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { PaymentsRouter } from "./payments.router"
import { PaymentsService } from "./payments.service"

describe("PaymentsRouter", () => {
  let router: PaymentsRouter
  let service: {
    createCheckout: Mock
    findMyPayments: Mock
    findOne: Mock
    list: Mock
    refund: Mock
    reconcile: Mock
    confirmPayment: Mock
    listProviders: Mock
    getActiveProvider: Mock
    activeCapabilities: { manualConfirmation: boolean }
  }

  const patientCtx = {
    user: { id: "user-1", role: "PATIENT" },
  } as unknown as AuthedTrpcContext

  const adminCtx = {
    user: { id: "admin-1", role: "ADMIN" },
  } as unknown as AuthedTrpcContext

  const withCapabilities = (manualConfirmation: boolean) => {
    service.activeCapabilities = { manualConfirmation }
    return new PaymentsRouter(service as unknown as PaymentsService)
  }

  beforeEach(() => {
    service = {
      createCheckout: vi.fn().mockResolvedValue({ id: "pay-1" }),
      findMyPayments: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue({ id: "pay-1" }),
      list: vi.fn().mockResolvedValue([]),
      refund: vi.fn().mockResolvedValue({ id: "pay-1", status: "REFUNDED" }),
      reconcile: vi.fn().mockResolvedValue({ reconciled: true }),
      confirmPayment: vi
        .fn()
        .mockResolvedValue({ id: "pay-1", status: "PAID" }),
      listProviders: vi
        .fn()
        .mockReturnValue([
          { id: "mock", label: "Local test checkout", active: true },
        ]),
      getActiveProvider: vi.fn().mockReturnValue({
        id: "mock",
        label: "Local test checkout",
        testMode: true,
        manualConfirmation: true,
        supportedMethods: ["test"],
        supportedCurrencies: ["PHP"],
      }),
      activeCapabilities: { manualConfirmation: true },
    }
    router = new PaymentsRouter(service as unknown as PaymentsService)
  })

  it("createCheckout forwards the patient's appointment", async () => {
    await router.createCheckout(patientCtx, { appointmentId: "appt-1" })
    expect(service.createCheckout).toHaveBeenCalledWith("user-1", "appt-1")
  })

  it("myPayments returns the signed-in patient's payments", async () => {
    await expect(router.myPayments(patientCtx)).resolves.toEqual([])
    expect(service.findMyPayments).toHaveBeenCalledWith("user-1")
  })

  it("byId forwards the actor and the payment id", async () => {
    await router.byId(patientCtx, { id: "pay-1" })
    expect(service.findOne).toHaveBeenCalledWith("user-1", "PATIENT", "pay-1")
  })

  it("list defaults the pagination for the admin console", async () => {
    await router.list(adminCtx, {})
    expect(service.list).toHaveBeenCalledWith(undefined, 50, 0)
  })

  it("list forwards the status filter", async () => {
    await router.list(adminCtx, { status: "PAID", limit: 10, offset: 20 })
    expect(service.list).toHaveBeenCalledWith("PAID", 10, 20)
  })

  it("refund forwards the reason", async () => {
    await router.refund(adminCtx, { id: "pay-1", reason: "Doctor unavailable" })
    expect(service.refund).toHaveBeenCalledWith(
      "admin-1",
      "pay-1",
      "Doctor unavailable",
    )
  })

  it("reconcile asks the provider for the current state", async () => {
    await router.reconcile(adminCtx, { id: "pay-1" })
    expect(service.reconcile).toHaveBeenCalledWith("pay-1")
  })

  it("activeProvider exposes the gateway without credentials", async () => {
    await expect(router.activeProvider()).resolves.toEqual(
      expect.objectContaining({ id: "mock", testMode: true }),
    )
  })

  it("providers lists the available gateways", async () => {
    await expect(router.providers()).resolves.toEqual([
      expect.objectContaining({ id: "mock" }),
    ])
    expect(service.listProviders).toHaveBeenCalled()
  })

  it("confirm confirms a payment in the local test flow", async () => {
    await router.confirm(patientCtx, { reference: "pay_ref" })
    expect(service.confirmPayment).toHaveBeenCalledWith("user-1", "pay_ref")
  })

  it("confirm is refused when the provider cannot be confirmed manually", async () => {
    const gatewayRouter = withCapabilities(false)
    await expect(
      gatewayRouter.confirm(patientCtx, { reference: "pay_ref" }),
    ).rejects.toThrow(/payment provider/i)
    expect(service.confirmPayment).not.toHaveBeenCalled()
  })
})
