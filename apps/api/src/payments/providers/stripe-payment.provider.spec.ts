import { createHmac } from "node:crypto"
import { StripePaymentProvider } from "./stripe-payment.provider"

describe("StripePaymentProvider", () => {
  const secret = "sk_test_123"
  const webhookSecret = "whsec_test_456"
  let provider: StripePaymentProvider

  beforeEach(() => {
    provider = new StripePaymentProvider(secret, webhookSecret)
  })

  const signed = (body: string, timestamp = Math.floor(Date.now() / 1000)) => ({
    "stripe-signature": `t=${timestamp},v1=${createHmac("sha256", webhookSecret)
      .update(`${timestamp}.${body}`)
      .digest("hex")}`,
  })

  const webhook = (body: string) =>
    provider.parseWebhook({
      rawBody: Buffer.from(body, "utf8"),
      headers: signed(body),
    })

  it("accepts a signed webhook and extracts the payment reference", async () => {
    const body = JSON.stringify({
      id: "evt_1",
      type: "checkout.session.completed",
      created: 1_700_000_000,
      data: {
        object: {
          id: "cs_1",
          amount_total: 75_000,
          currency: "php",
          metadata: { reference: "pay_ref" },
          payment_intent: "pi_1",
        },
      },
    })

    const events = await webhook(body)
    expect(events).toHaveLength(1)
    expect(events[0]).toEqual(
      expect.objectContaining({
        id: "evt_1",
        reference: "pay_ref",
        type: "paid",
        providerReference: "pi_1",
        amount: 75_000,
        currency: "PHP",
      }),
    )
  })

  it("falls back to the client reference id", async () => {
    const body = JSON.stringify({
      id: "evt_2",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_2",
          client_reference_id: "pay_ref_2",
          payment_status: "paid",
        },
      },
    })
    const events = await webhook(body)
    expect(events[0].reference).toBe("pay_ref_2")
  })

  it("maps an expired checkout session to a failure", async () => {
    const body = JSON.stringify({
      id: "evt_3",
      type: "checkout.session.expired",
      data: {
        object: { id: "cs_3", metadata: { reference: "pay_ref" } },
      },
    })
    const events = await webhook(body)
    expect(events[0].type).toBe("failed")
  })

  it("maps a refund event", async () => {
    const body = JSON.stringify({
      id: "evt_4",
      type: "charge.refunded",
      data: {
        object: { id: "ch_1", metadata: { reference: "pay_ref" } },
      },
    })
    const events = await webhook(body)
    expect(events[0].type).toBe("refunded")
  })

  it("ignores an event type it does not know", async () => {
    const body = JSON.stringify({
      id: "evt_5",
      type: "customer.created",
      data: { object: { id: "cus_1", metadata: { reference: "pay_ref" } } },
    })
    await expect(webhook(body)).rejects.toThrow(
      /did not contain a payment event/i,
    )
  })

  it("rejects a webhook with an invalid signature", async () => {
    const body = JSON.stringify({
      id: "evt_1",
      type: "checkout.session.completed",
    })
    await expect(
      provider.parseWebhook({
        rawBody: Buffer.from(body, "utf8"),
        headers: {
          "stripe-signature": `t=${Math.floor(Date.now() / 1000)},v1=deadbeef`,
        },
      }),
    ).rejects.toThrow(/signature is invalid/i)
  })

  it("rejects a webhook without a signature", async () => {
    await expect(
      provider.parseWebhook({ rawBody: Buffer.from("{}"), headers: {} }),
    ).rejects.toThrow(/signature is missing/i)
  })

  it("rejects a stale signature (replay protection)", async () => {
    const body = JSON.stringify({
      id: "evt_1",
      type: "checkout.session.completed",
      data: { object: { id: "cs_1", metadata: { reference: "pay_ref" } } },
    })
    const old = Math.floor(Date.now() / 1000) - 3600
    await expect(
      provider.parseWebhook({
        rawBody: Buffer.from(body, "utf8"),
        headers: signed(body, old),
      }),
    ).rejects.toThrow(/too old/i)
  })

  it("rejects a webhook when no webhook secret is configured", async () => {
    const unsignedProvider = new StripePaymentProvider(secret, "")
    await expect(
      unsignedProvider.parseWebhook({
        rawBody: Buffer.from("{}"),
        headers: {},
      }),
    ).rejects.toThrow(/secret is not configured/i)
  })

  it("creates a checkout session with the metadata reference", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "cs_1",
          url: "https://checkout.stripe.test/c/pay/cs_1",
          payment_status: "unpaid",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    )

    const session = await provider.createCheckout({
      reference: "pay_ref",
      amount: 75_000,
      currency: "PHP",
      description: "Consultation",
      successUrl: "http://localhost:3000/success",
      cancelUrl: "http://localhost:3000/cancel",
      customer: { email: "alice@example.com", name: "Alice" },
      metadata: { appointmentId: "appt-1" },
    })

    expect(session).toEqual(
      expect.objectContaining({
        id: "cs_1",
        checkoutUrl: "https://checkout.stripe.test/c/pay/cs_1",
        state: "pending",
      }),
    )

    const [, init] = fetchMock.mock.calls[0]
    const body = new URLSearchParams(String(init?.body))
    expect(body.get("metadata[reference]")).toBe("pay_ref")
    expect(body.get("line_items[0][price_data][unit_amount]")).toBe("75000")
    expect(body.get("line_items[0][price_data][currency]")).toBe("php")
    expect(body.get("customer_email")).toBe("alice@example.com")
    fetchMock.mockRestore()
  })

  it("fails when the provider rejects the checkout", async () => {
    const fetchMock = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("nope", { status: 422 }))
    await expect(
      provider.createCheckout({
        reference: "pay_ref",
        amount: 75_000,
        currency: "PHP",
        description: "Consultation",
        successUrl: "http://localhost:3000/success",
        cancelUrl: "http://localhost:3000/cancel",
        customer: { email: "alice@example.com" },
      }),
    ).rejects.toThrow(/rejected the checkout/i)
    fetchMock.mockRestore()
  })

  it("requests a refund through the refunds endpoint", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "re_1", status: "succeeded" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    )

    const result = await provider.refund({
      providerReference: "pi_1",
      amount: 75_000,
      reason: "Doctor unavailable",
    })

    expect(result).toEqual(
      expect.objectContaining({ id: "re_1", accepted: true }),
    )
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toContain("/v1/refunds")
    const body = new URLSearchParams(String(init?.body))
    expect(body.get("payment_intent")).toBe("pi_1")
    expect(body.get("amount")).toBe("75000")
    fetchMock.mockRestore()
  })

  it("reports a rejected refund", async () => {
    const fetchMock = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("nope", { status: 400 }))
    const result = await provider.refund({
      providerReference: "pi_1",
      reason: "Doctor unavailable",
    })
    expect(result.accepted).toBe(false)
    fetchMock.mockRestore()
  })

  it("fetches the current state of a checkout session", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "cs_1",
          payment_status: "paid",
          amount_total: 75_000,
          currency: "php",
          metadata: { reference: "pay_ref" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    )

    const details = await provider.fetchPayment("cs_1")
    expect(details).toEqual(
      expect.objectContaining({
        providerReference: "cs_1",
        reference: "pay_ref",
        state: "paid",
        amount: 75_000,
        currency: "PHP",
      }),
    )
    fetchMock.mockRestore()
  })

  it("declares its capabilities", () => {
    expect(provider.capabilities).toEqual(
      expect.objectContaining({
        hostedCheckout: true,
        refunds: true,
        webhooks: true,
        manualConfirmation: false,
        testMode: false,
      }),
    )
  })
})
