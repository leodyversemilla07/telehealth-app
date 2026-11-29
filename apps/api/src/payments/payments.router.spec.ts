import type { AuthedTrpcContext } from "../trpc/context.types"
import { PaymentsRouter } from "./payments.router"
import { PaymentsService } from "./payments.service"

describe("PaymentsRouter", () => {
  let router: PaymentsRouter
  let service: {
    createCheckout: jest.Mock
    findMyPayments: jest.Mock
    findOne: jest.Mock
    list: jest.Mock
    refund: jest.Mock
    markPaid: jest.Mock
  }

  const patientCtx = {
    user: { id: "user-1", role: "PATIENT" },
  } as unknown as AuthedTrpcContext

  const adminCtx = {
    user: { id: "admin-1", role: "ADMIN" },
  } as unknown as AuthedTrpcContext

  beforeEach(() => {
    service = {
      createCheckout: jest.fn().mockResolvedValue({ id: "pay-1" }),
      findMyPayments: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue({ id: "pay-1" }),
      list: jest.fn().mockResolvedValue([]),
      refund: jest.fn().mockResolvedValue({ id: "pay-1", status: "REFUNDED" }),
      markPaid: jest.fn().mockResolvedValue({ id: "pay-1", status: "PAID" }),
    }
    router = new PaymentsRouter(service as unknown as PaymentsService, "mock")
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

  it("mockPay confirms a payment in the mock flow", async () => {
    await router.mockPay(patientCtx, { reference: "pay_ref" })
    expect(service.markPaid).toHaveBeenCalledWith("user-1", "pay_ref")
  })

  it("mockPay is refused when a real provider is configured", async () => {
    const gatewayRouter = new PaymentsRouter(
      service as unknown as PaymentsService,
      "paymongo",
    )
    await expect(
      gatewayRouter.mockPay(patientCtx, { reference: "pay_ref" }),
    ).rejects.toThrow(/payment provider/i)
    expect(service.markPaid).not.toHaveBeenCalled()
  })
})
