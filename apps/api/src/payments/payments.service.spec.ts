import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common"
import type { PaymentProvider } from "./payment-provider"
import { PaymentProvidersService } from "./payment-providers.service"
import { PaymentsService } from "./payments.service"

describe("PaymentsService", () => {
  let service: PaymentsService
  let prisma: {
    appointment: { findUnique: jest.Mock }
    payment: {
      findFirst: jest.Mock
      findUnique: jest.Mock
      findMany: jest.Mock
      upsert: jest.Mock
      update: jest.Mock
      updateMany: jest.Mock
    }
  }
  let auditLogs: { createLog: jest.Mock }
  let provider: PaymentProvider & {
    createCheckout: jest.Mock
    refund: jest.Mock
    fetchPayment: jest.Mock
    parseWebhook: jest.Mock
  }
  let providers: PaymentProvidersService

  const appointment = {
    id: "appt-1",
    patientId: "user-1",
    status: "BOOKED",
    patient: { id: "user-1", email: "alice@example.com", name: "Alice" },
    doctor: {
      pricePerVisit: { toString: () => "750" },
      user: { name: "Dr. Dela Cruz" },
    },
  }

  const paymentRow = {
    id: "pay-1",
    appointmentId: "appt-1",
    patientId: "user-1",
    amount: { toString: () => "750" },
    currency: "PHP",
    status: "PENDING",
    provider: "mock",
    reference: "pay_ref",
    providerReference: "mock_pay_ref",
    checkoutUrl: "/patient/payments/checkout/pay_ref",
    paidAt: null,
    refundedAt: null,
    failureReason: null,
    lastEventId: null,
    createdAt: new Date("2026-11-29T10:00:00.000Z"),
    appointment: {
      startTime: new Date("2026-12-01T10:00:00.000Z"),
      doctor: { user: { name: "Dr. Dela Cruz" } },
    },
    patient: { name: "Alice", email: "alice@example.com" },
  }

  beforeEach(() => {
    prisma = {
      appointment: { findUnique: jest.fn().mockResolvedValue(appointment) },
      payment: {
        // The service asks for the settled payment and the pending payment
        // separately — the mock answers by the requested status.
        findFirst: jest
          .fn()
          .mockImplementation(({ where }: { where?: { status?: string } }) =>
            Promise.resolve(
              where?.status === "PENDING"
                ? { ...paymentRow, status: "PENDING" }
                : null,
            ),
          ),
        findUnique: jest.fn().mockResolvedValue(paymentRow),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue(paymentRow),
        // Echo the requested update so the returned row carries the new status.
        update: jest
          .fn()
          .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
            Promise.resolve({ ...paymentRow, ...data }),
          ),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    }
    auditLogs = { createLog: jest.fn() }
    provider = {
      name: "mock",
      capabilities: {
        hostedCheckout: true,
        refunds: true,
        webhooks: false,
        manualConfirmation: true,
        testMode: true,
        supportedCurrencies: ["PHP"],
        supportedMethods: ["test"],
      },
      createCheckout: jest.fn().mockResolvedValue({
        id: "mock_pay_ref",
        checkoutUrl: "/patient/payments/checkout/pay_ref",
        state: "pending",
      }),
      refund: jest.fn().mockResolvedValue({ id: "refund-1", accepted: true }),
      fetchPayment: jest.fn().mockResolvedValue({
        providerReference: "mock_pay_ref",
        state: "pending",
      }),
      parseWebhook: jest.fn().mockResolvedValue([]),
    }

    providers = {
      active: provider,
      activeProviderId: "mock",
      paymentCurrency: "PHP",
      resolve: jest.fn().mockReturnValue(provider),
      describe: jest.fn().mockReturnValue([
        {
          id: "mock",
          label: "Local test checkout",
          active: true,
          capabilities: provider.capabilities,
        },
      ]),
    } as unknown as PaymentProvidersService

    service = new PaymentsService(
      prisma as never,
      auditLogs as never,
      providers,
      "http://localhost:3000",
    )
  })

  describe("createCheckout", () => {
    it("charges the doctor's listed price, not a client-provided amount", async () => {
      const result = await service.createCheckout("user-1", "appt-1")

      expect(provider.createCheckout).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 75_000,
          currency: "PHP",
          reference: expect.stringContaining("pay_"),
        }),
      )
      expect(result.amount).toBe(750)
      expect(result.status).toBe("PENDING")
    })

    it("refuses an appointment that belongs to another patient", async () => {
      await expect(
        service.createCheckout("user-2", "appt-1"),
      ).rejects.toBeInstanceOf(ForbiddenException)
    })

    it("refuses a cancelled appointment", async () => {
      prisma.appointment.findUnique.mockResolvedValue({
        ...appointment,
        status: "CANCELLED",
      })
      await expect(
        service.createCheckout("user-1", "appt-1"),
      ).rejects.toBeInstanceOf(BadRequestException)
    })

    it("refuses an appointment that is already paid", async () => {
      prisma.payment.findFirst.mockImplementation(
        ({ where }: { where?: { status?: string } }) =>
          Promise.resolve(
            where?.status === "PAID" ? { ...paymentRow, status: "PAID" } : null,
          ),
      )
      await expect(service.createCheckout("user-1", "appt-1")).rejects.toThrow(
        /already paid/i,
      )
    })

    it("reuses the pending payment of the appointment", async () => {
      prisma.payment.findFirst.mockImplementation(
        ({ where }: { where?: { status?: string } }) =>
          Promise.resolve(
            where?.status === "PENDING"
              ? { ...paymentRow, status: "PENDING" }
              : null,
          ),
      )
      await service.createCheckout("user-1", "appt-1")

      expect(prisma.payment.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { reference: "pay_ref" },
          update: expect.objectContaining({
            providerReference: "mock_pay_ref",
          }),
        }),
      )
    })

    it("reports the provider mode of the payment", async () => {
      const result = await service.createCheckout("user-1", "appt-1")
      expect(result.providerMode).toBe("test")
      expect(result.provider).toBe("mock")
    })
  })

  describe("confirmPayment", () => {
    it("marks a pending payment as paid and writes an audit log", async () => {
      const result = await service.confirmPayment("user-1", "pay_ref")
      expect(prisma.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "pay-1" },
          data: expect.objectContaining({ status: "PAID" }),
        }),
      )
      expect(auditLogs.createLog).toHaveBeenCalledWith(
        "user-1",
        "Paid consultation fee",
        "appt-1",
        expect.stringContaining("750"),
      )
      expect(result.status).toBe("PAID")
    })

    it("is idempotent for an already paid payment", async () => {
      prisma.payment.findUnique.mockResolvedValue({
        ...paymentRow,
        status: "PAID",
      })
      const result = await service.confirmPayment("user-1", "pay_ref")
      expect(prisma.payment.update).not.toHaveBeenCalled()
      expect(result.status).toBe("PAID")
    })

    it("refuses a payment that belongs to another patient", async () => {
      await expect(
        service.confirmPayment("user-2", "pay_ref"),
      ).rejects.toBeInstanceOf(ForbiddenException)
    })

    it("refuses to settle a cancelled payment", async () => {
      prisma.payment.findUnique.mockResolvedValue({
        ...paymentRow,
        status: "CANCELLED",
      })
      await expect(service.confirmPayment("user-1", "pay_ref")).rejects.toThrow(
        /cancelled/i,
      )
    })
  })

  describe("applyWebhookEvents", () => {
    it("marks a pending payment as paid", async () => {
      const results = await service.applyWebhookEvents([
        {
          id: "evt_1",
          reference: "pay_ref",
          type: "paid",
        },
      ])
      expect(results[0]).toEqual({
        reference: "pay_ref",
        applied: true,
        status: "PAID",
      })
      expect(prisma.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: "PAID",
            lastEventId: "evt_1",
          }),
        }),
      )
    })

    it("marks a settled payment as refunded", async () => {
      prisma.payment.findUnique.mockResolvedValue({
        ...paymentRow,
        status: "PAID",
      })
      const results = await service.applyWebhookEvents([
        { id: "evt_2", reference: "pay_ref", type: "refunded" },
      ])
      expect(results[0]).toEqual({
        reference: "pay_ref",
        applied: true,
        status: "REFUNDED",
      })
    })

    it("marks a pending payment as failed", async () => {
      const results = await service.applyWebhookEvents([
        { id: "evt_3", reference: "pay_ref", type: "failed" },
      ])
      expect(results[0].status).toBe("FAILED")
    })

    it("ignores a duplicate paid event", async () => {
      prisma.payment.findUnique.mockResolvedValue({
        ...paymentRow,
        status: "PAID",
      })
      const results = await service.applyWebhookEvents([
        { id: "evt_1", reference: "pay_ref", type: "paid" },
      ])
      expect(results[0].applied).toBe(false)
      expect(prisma.payment.update).not.toHaveBeenCalled()
    })

    it("ignores an event that was already applied", async () => {
      prisma.payment.findUnique.mockResolvedValue({
        ...paymentRow,
        status: "PENDING",
        lastEventId: "evt_1",
      })
      const results = await service.applyWebhookEvents([
        { id: "evt_1", reference: "pay_ref", type: "paid" },
      ])
      expect(results[0].applied).toBe(false)
      expect(prisma.payment.update).not.toHaveBeenCalled()
    })

    it("never undoes a settled payment with a late failure event", async () => {
      prisma.payment.findUnique.mockResolvedValue({
        ...paymentRow,
        status: "PAID",
      })
      const results = await service.applyWebhookEvents([
        { id: "evt_4", reference: "pay_ref", type: "failed" },
      ])
      expect(results[0].applied).toBe(false)
      expect(prisma.payment.update).not.toHaveBeenCalled()
    })

    it("ignores an event for an unknown reference", async () => {
      prisma.payment.findUnique.mockResolvedValue(null)
      const results = await service.applyWebhookEvents([
        { id: "evt_1", reference: "pay_unknown", type: "paid" },
      ])
      expect(results[0].applied).toBe(false)
    })
  })

  describe("refund", () => {
    beforeEach(() => {
      prisma.payment.findUnique.mockResolvedValue({
        ...paymentRow,
        status: "PAID",
      })
    })

    it("refunds a settled payment through the provider", async () => {
      const result = await service.refund(
        "admin-1",
        "pay-1",
        "Doctor unavailable",
      )
      expect(provider.refund).toHaveBeenCalledWith(
        expect.objectContaining({
          providerReference: "mock_pay_ref",
          amount: 75_000,
          reason: "Doctor unavailable",
        }),
      )
      expect(result.status).toBe("REFUNDED")
    })

    it("refunds through the provider that handled the payment", async () => {
      await service.refund("admin-1", "pay-1", "Doctor unavailable")
      expect(providers.resolve).toHaveBeenCalledWith("mock")
    })

    it("refuses to refund a pending payment", async () => {
      prisma.payment.findUnique.mockResolvedValue(paymentRow)
      await expect(
        service.refund("admin-1", "pay-1", "Doctor unavailable"),
      ).rejects.toThrow(/settled payment/i)
    })

    it("surfaces a provider rejection", async () => {
      provider.refund.mockResolvedValue({
        id: "",
        accepted: false,
        message: "Refund window expired",
      })
      await expect(
        service.refund("admin-1", "pay-1", "Doctor unavailable"),
      ).rejects.toThrow(/Refund window expired/)
    })

    it("refuses when the provider does not support refunds", async () => {
      const limited = {
        ...provider,
        capabilities: { ...provider.capabilities, refunds: false },
      }
      ;(providers.resolve as jest.Mock).mockReturnValue(limited)

      await expect(
        service.refund("admin-1", "pay-1", "Doctor unavailable"),
      ).rejects.toThrow(/does not support refunds/i)
    })
  })

  describe("reconcile", () => {
    it("applies the state the provider reports", async () => {
      provider.fetchPayment.mockResolvedValue({
        providerReference: "mock_pay_ref",
        state: "paid",
      })

      const result = await service.reconcile("pay-1")

      expect(result.reconciled).toBe(true)
      expect(prisma.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "PAID" }),
        }),
      )
    })

    it("does nothing when the provider reports no change", async () => {
      provider.fetchPayment.mockResolvedValue({
        providerReference: "mock_pay_ref",
        state: "pending",
      })

      const result = await service.reconcile("pay-1")

      expect(result.reconciled).toBe(false)
      expect(prisma.payment.update).not.toHaveBeenCalled()
    })

    it("reports an unreachable provider", async () => {
      provider.fetchPayment.mockResolvedValue(null)
      await expect(service.reconcile("pay-1")).rejects.toThrow(
        /could not be reached/i,
      )
    })
  })

  describe("findOne", () => {
    it("lets the patient see their own payment", async () => {
      await expect(
        service.findOne("user-1", "PATIENT", "pay-1"),
      ).resolves.toEqual(expect.objectContaining({ id: "pay-1" }))
    })

    it("refuses an unrelated patient", async () => {
      await expect(
        service.findOne("user-2", "PATIENT", "pay-1"),
      ).rejects.toBeInstanceOf(ForbiddenException)
    })

    it("returns 404 for an unknown payment", async () => {
      prisma.payment.findUnique.mockResolvedValue(null)
      await expect(
        service.findOne("user-1", "PATIENT", "pay-1"),
      ).rejects.toBeInstanceOf(NotFoundException)
    })
  })

  it("cancels the pending payments of a cancelled appointment", async () => {
    await expect(service.cancelPendingPayments("appt-1")).resolves.toBe(1)
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { appointmentId: "appt-1", status: "PENDING" },
      data: { status: "CANCELLED" },
    })
  })

  it("lists the available providers", () => {
    expect(service.listProviders()).toEqual([
      expect.objectContaining({ id: "mock", active: true }),
    ])
  })
})
