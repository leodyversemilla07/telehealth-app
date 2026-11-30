import { createHmac } from "node:crypto"
import type { PaymentProvider } from "./payment-provider"
import {
  createPaymentProvider,
  getPaymentProviderDefinition,
  listPaymentProviderIds,
  PAYMENT_PROVIDERS,
  requiredEnvForProvider,
} from "./payment-providers"
import { MockPaymentProvider } from "./providers/mock-payment.provider"
import { PayMongoPaymentProvider } from "./providers/paymongo-payment.provider"
import { StripePaymentProvider } from "./providers/stripe-payment.provider"

/**
 * The provider contract.
 *
 * Every gateway must behave the same way from the app's point of view: the
 * booking flow, the webhook handling and the admin console only rely on the
 * behaviour asserted here. A new gateway is only accepted once it passes
 * this suite — that is what keeps the payment layer provider-agnostic.
 */
interface ProviderFixture {
  id: string
  create: (env: NodeJS.ProcessEnv) => PaymentProvider
  env: NodeJS.ProcessEnv
  /** Sign a webhook body the way this gateway does. */
  sign: (body: string) => Record<string, string>
  /** A webhook body carrying our payment reference. */
  webhookBody: (reference: string) => string
  /** The reference the webhook body carries. */
  reference: string
}

const FIXTURES: ProviderFixture[] = [
  {
    id: "mock",
    create: () => new MockPaymentProvider(),
    env: {},
    sign: () => ({}),
    webhookBody: () => "{}",
    reference: "pay_ref",
  },
  {
    id: "paymongo",
    create: (env) =>
      new PayMongoPaymentProvider(
        env.PAYMONGO_SECRET_KEY ?? "",
        env.PAYMONGO_WEBHOOK_SECRET ?? "",
      ),
    env: {
      PAYMONGO_SECRET_KEY: "sk_test_123",
      PAYMONGO_WEBHOOK_SECRET: "whsec_test_456",
    },
    sign: (body) => ({
      "x-pm-signature": createHmac("sha256", "whsec_test_456")
        .update(body)
        .digest("base64"),
    }),
    webhookBody: (reference) =>
      JSON.stringify({
        data: {
          id: "evt_1",
          type: "checkout_session.payment.paid",
          attributes: {
            data: { id: "chk_1", attributes: { metadata: { reference } } },
          },
        },
      }),
    reference: "pay_ref",
  },
  {
    id: "stripe",
    create: (env) =>
      new StripePaymentProvider(
        env.STRIPE_SECRET_KEY ?? "",
        env.STRIPE_WEBHOOK_SECRET ?? "",
      ),
    env: {
      STRIPE_SECRET_KEY: "sk_test_123",
      STRIPE_WEBHOOK_SECRET: "whsec_test_456",
    },
    sign: (body) => {
      const timestamp = Math.floor(Date.now() / 1000)
      return {
        "stripe-signature": `t=${timestamp},v1=${createHmac(
          "sha256",
          "whsec_test_456",
        )
          .update(`${timestamp}.${body}`)
          .digest("hex")}`,
      }
    },
    webhookBody: (reference) =>
      JSON.stringify({
        id: "evt_1",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_1",
            payment_status: "paid",
            metadata: { reference },
          },
        },
      }),
    reference: "pay_ref",
  },
]

const checkoutInput = {
  reference: "pay_ref",
  amount: 75_000,
  currency: "PHP",
  description: "Consultation",
  successUrl: "http://localhost:3000/success",
  cancelUrl: "http://localhost:3000/cancel",
  customer: { email: "alice@example.com", name: "Alice" },
  metadata: { appointmentId: "appt-1" },
}

/** A fetch response that satisfies every gateway's response shape. */
const universalResponse = () =>
  new Response(
    JSON.stringify({
      id: "cs_1",
      url: "https://gateway.test/checkout/cs_1",
      status: "succeeded",
      data: {
        id: "cs_1",
        attributes: {
          checkout_url: "https://gateway.test/checkout/cs_1",
          metadata: { reference: "pay_ref" },
          payment_intent: {
            id: "pi_1",
            attributes: { amount: 75_000, currency: "PHP", status: "PAID" },
          },
        },
      },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  )

describe("payment provider contract", () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  describe("the registry", () => {
    it("registers every provider with a label and capabilities", () => {
      expect(listPaymentProviderIds().length).toBeGreaterThanOrEqual(3)
      for (const id of listPaymentProviderIds()) {
        const definition = getPaymentProviderDefinition(id)
        expect(definition).toBeDefined()
        expect(definition?.label).toBeTruthy()
        expect(typeof definition?.capabilities.hostedCheckout).toBe("boolean")
        expect(
          definition?.capabilities.supportedCurrencies.length,
        ).toBeGreaterThan(0)
      }
    })

    it("refuses an unknown provider", () => {
      expect(() => createPaymentProvider("does-not-exist", {})).toThrow(
        /unknown payment provider/i,
      )
      expect(getPaymentProviderDefinition("does-not-exist")).toBeUndefined()
    })

    it("refuses to build a provider whose credentials are missing", () => {
      expect(() => createPaymentProvider("paymongo", {})).toThrow(
        /requires PAYMONGO_SECRET_KEY, PAYMONGO_WEBHOOK_SECRET/,
      )
      expect(() => createPaymentProvider("stripe", {})).toThrow(
        /requires STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET/,
      )
      expect(requiredEnvForProvider("mock")).toEqual([])
    })

    it("builds every registered provider when its environment is complete", () => {
      for (const fixture of FIXTURES) {
        const provider = createPaymentProvider(fixture.id, fixture.env)
        expect(provider.name).toBe(fixture.id)
      }
    })

    it("keeps the provider ids and the definitions in sync", () => {
      for (const id of listPaymentProviderIds()) {
        expect(PAYMENT_PROVIDERS[id].id).toBe(id)
      }
    })
  })

  describe.each(FIXTURES)("the $id provider", (fixture) => {
    const provider = () => fixture.create(fixture.env)

    it("declares a stable id and its capabilities", () => {
      const instance = provider()
      expect(instance.name).toBe(fixture.id)
      expect(instance.capabilities.supportedCurrencies).toContain("PHP")
      expect(instance.capabilities.testMode).toBe(fixture.id === "mock")
      expect(instance.capabilities.manualConfirmation).toBe(
        fixture.id === "mock",
      )
    })

    it("opens a checkout that returns a session id and a checkout URL", async () => {
      const fetchMock = jest
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(universalResponse())

      const session = await provider().createCheckout(checkoutInput)

      expect(session.id).toBeTruthy()
      // The local provider returns an internal page, a real gateway an
      // external URL — both are valid checkout destinations.
      expect(session.checkoutUrl).toMatch(/^(https?:\/\/|\/)/)
      expect(session.state ?? "pending").toBe("pending")

      // The reference must travel with the checkout so the webhook can be
      // matched to our payment row (the local provider has no request body).
      const body = String(fetchMock.mock.calls[0]?.[1]?.body ?? "")
      if (body) {
        expect(body).toContain("pay_ref")
      }
    })

    it("refunds through the provider", async () => {
      jest.spyOn(globalThis, "fetch").mockResolvedValue(universalResponse())

      const result = await provider().refund({
        providerReference: "cs_1",
        amount: 75_000,
        reason: "Doctor unavailable",
      })

      expect(result.accepted).toBe(true)
      expect(result.id).toBeTruthy()
    })

    it("reports the current state of a payment", async () => {
      jest.spyOn(globalThis, "fetch").mockResolvedValue(universalResponse())

      const details = await provider().fetchPayment("cs_1")

      expect(details).not.toBeNull()
      expect(details?.providerReference).toBeTruthy()
      expect(["pending", "paid", "failed", "refunded", "cancelled"]).toContain(
        details?.state,
      )
    })

    if (fixture.id !== "mock") {
      it("normalizes a signed webhook into a canonical event", async () => {
        const body = fixture.webhookBody(fixture.reference)

        const events = await provider().parseWebhook({
          rawBody: Buffer.from(body, "utf8"),
          headers: fixture.sign(body),
        })

        expect(events).toHaveLength(1)
        expect(events[0].reference).toBe(fixture.reference)
        expect(events[0].type).toBe("paid")
        expect(events[0].id).toBeTruthy()
      })

      it("rejects a webhook with a broken signature", async () => {
        const body = fixture.webhookBody(fixture.reference)

        await expect(
          provider().parseWebhook({
            rawBody: Buffer.from(body, "utf8"),
            headers: {
              "x-pm-signature": "broken",
              "stripe-signature": "broken",
            },
          }),
        ).rejects.toThrow(/signature/i)
      })
    } else {
      it("does not accept webhooks", async () => {
        await expect(
          provider().parseWebhook({
            rawBody: Buffer.from("{}"),
            headers: {},
          }),
        ).rejects.toThrow(/does not receive webhooks/i)
      })
    }
  })
})
