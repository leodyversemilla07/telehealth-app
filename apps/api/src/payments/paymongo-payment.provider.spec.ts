import { createHmac } from "node:crypto"
import { PayMongoPaymentProvider } from "./paymongo-payment.provider"

describe("PayMongoPaymentProvider", () => {
  const secret = "sk_test_123"
  const webhookSecret = "whsec_test_456"
  let provider: PayMongoPaymentProvider

  beforeEach(() => {
    provider = new PayMongoPaymentProvider(secret, webhookSecret)
  })

  const signed = (body: string, headerName = "x-pm-signature") => ({
    [headerName]: createHmac("sha256", webhookSecret)
      .update(body)
      .digest("base64"),
  })

  it("accepts a signed webhook and extracts the payment reference", async () => {
    const body = JSON.stringify({
      data: {
        id: "evt_1",
        type: "checkout_session.payment.paid",
        attributes: {
          data: {
            id: "chk_1",
            attributes: { metadata: { reference: "pay_ref" } },
          },
        },
      },
    })

    const events = await provider.parseWebhook(body, signed(body))
    expect(events).toHaveLength(1)
    expect(events[0]).toEqual(
      expect.objectContaining({
        reference: "pay_ref",
        type: "checkout_session.payment.paid",
        paid: true,
        failed: false,
        refunded: false,
      }),
    )
  })

  it("accepts a hex encoded signature", async () => {
    const body = JSON.stringify({
      data: {
        type: "checkout_session.payment.paid",
        attributes: { metadata: { reference: "pay_ref" } },
      },
    })
    const hex = createHmac("sha256", webhookSecret).update(body).digest("hex")
    const events = await provider.parseWebhook(body, { "x-pm-signature": hex })
    expect(events[0].reference).toBe("pay_ref")
  })

  it("rejects a webhook with an invalid signature", async () => {
    const body = JSON.stringify({ data: { type: "paid" } })
    await expect(
      provider.parseWebhook(body, { "x-pm-signature": "not-the-signature" }),
    ).rejects.toThrow(/signature is invalid/i)
  })

  it("rejects a webhook without a signature", async () => {
    await expect(provider.parseWebhook("{}", {})).rejects.toThrow(
      /signature is missing/i,
    )
  })

  it("rejects a webhook when no webhook secret is configured", async () => {
    const unsignedProvider = new PayMongoPaymentProvider(secret, "")
    await expect(unsignedProvider.parseWebhook("{}", {})).rejects.toThrow(
      /secret is not configured/i,
    )
  })

  it("maps a failed event", async () => {
    const body = JSON.stringify({
      data: {
        type: "checkout_session.payment.failed",
        attributes: { metadata: { reference: "pay_ref" } },
      },
    })
    const events = await provider.parseWebhook(body, signed(body))
    expect(events[0].failed).toBe(true)
    expect(events[0].paid).toBe(false)
  })

  it("maps a refunded event", async () => {
    const body = JSON.stringify({
      data: {
        type: "checkout_session.refunded",
        attributes: { metadata: { reference: "pay_ref" } },
      },
    })
    const events = await provider.parseWebhook(body, signed(body))
    expect(events[0].refunded).toBe(true)
  })

  it("rejects a payload without a payment reference", async () => {
    const body = JSON.stringify({
      data: { type: "checkout_session.payment.paid" },
    })
    await expect(provider.parseWebhook(body, signed(body))).rejects.toThrow(
      /did not contain a payment event/i,
    )
  })

  it("creates a checkout session with the metadata reference", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            id: "chk_1",
            attributes: {
              checkout_url: "https://paymongo.test/checkout/chk_1",
            },
          },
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
        id: "chk_1",
        checkoutUrl: "https://paymongo.test/checkout/chk_1",
      }),
    )

    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String(init?.body))
    expect(body.data.attributes.metadata.reference).toBe("pay_ref")
    expect(body.data.attributes.line_items[0].amount).toBe(75_000)
    expect(body.data.attributes.billing.email).toBe("alice@example.com")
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
})
