import { createHmac, timingSafeEqual } from "node:crypto"
import { Logger } from "@nestjs/common"
import type {
  CheckoutSession,
  CreateCheckoutInput,
  PaymentDetails,
  PaymentEvent,
  PaymentEventType,
  PaymentProvider,
  ProviderCapabilities,
  RefundInput,
  RefundResult,
  WebhookRequest,
} from "../payment-provider"

const STRIPE_API_BASE = "https://api.stripe.com/v1"

/** Stripe sends the webhook signature in the `Stripe-Signature` header. */
const SIGNATURE_HEADER = "stripe-signature"

/** Stripe rejects replayed signatures older than this (seconds). */
const SIGNATURE_TOLERANCE_SECONDS = 300

interface StripeCheckoutSession {
  id?: string
  url?: string
  status?: string
  payment_status?: string
  amount_total?: number
  currency?: string
  metadata?: Record<string, string>
  payment_intent?: string | { id?: string }
  expires_at?: number
}

/** What Stripe can do. */
export const STRIPE_CAPABILITIES: ProviderCapabilities = {
  hostedCheckout: true,
  refunds: true,
  webhooks: true,
  manualConfirmation: false,
  testMode: false,
  supportedCurrencies: ["PHP", "USD", "EUR", "JPY"],
  supportedMethods: ["card", "gcash", "maya", "wallet"],
}

/**
 * Stripe payment provider (https://stripe.com).
 *
 * Stripe uses a different API shape than PayMongo (form-encoded REST, a
 * Checkout Session primitive, `stripe-signature` webhooks) — which is
 * exactly why the app talks to gateways through the canonical
 * {@link PaymentProvider} contract instead of a gateway-specific service.
 *
 * Webhooks are authenticated with the `Stripe-Signature` header: an
 * HMAC-SHA256 of `<timestamp>.<raw body>` whose hex digest must match one
 * of the `v1=` entries, and whose timestamp must be recent enough.
 */
export class StripePaymentProvider implements PaymentProvider {
  readonly name = "stripe"
  readonly capabilities: ProviderCapabilities = STRIPE_CAPABILITIES
  private readonly logger = new Logger(StripePaymentProvider.name)

  constructor(
    private readonly secretKey: string,
    private readonly webhookSecret: string,
  ) {}

  async createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession> {
    const body = new URLSearchParams()
    body.set("mode", "payment")
    body.set("success_url", input.successUrl)
    body.set("cancel_url", input.cancelUrl)
    body.set("client_reference_id", input.reference)
    body.set("customer_email", input.customer.email)
    body.set(
      "line_items[0][price_data][currency]",
      input.currency.toLowerCase(),
    )
    body.set("line_items[0][price_data][unit_amount]", String(input.amount))
    body.set("line_items[0][price_data][product_data][name]", input.description)
    body.set("line_items[0][quantity]", "1")
    // Stripe echoes the metadata back in the webhook payload, which is how
    // we match an event to our payment row.
    body.set("metadata[reference]", input.reference)
    body.set("payment_intent_data[metadata][reference]", input.reference)
    for (const [key, value] of Object.entries(input.metadata ?? {})) {
      body.set(`metadata[${key}]`, value)
    }

    const response = await fetch(`${STRIPE_API_BASE}/checkout/sessions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
    })

    if (!response.ok) {
      const text = await response.text()
      this.logger.error(
        `Stripe checkout creation failed (${response.status}): ${text}`,
      )
      throw new Error(
        `Payment provider rejected the checkout (${response.status})`,
      )
    }

    const session = (await response.json()) as StripeCheckoutSession
    if (!session.id || !session.url) {
      throw new Error("Payment provider returned an incomplete checkout")
    }

    return {
      id: session.id,
      checkoutUrl: session.url,
      expiresAt: session.expires_at
        ? new Date(session.expires_at * 1000)
        : null,
      state: mapStripePaymentStatus(session.payment_status),
    }
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    const body = new URLSearchParams()
    body.set("payment_intent", input.providerReference)
    if (input.amount !== undefined) {
      body.set("amount", String(input.amount))
    }
    // Stripe only accepts a fixed set of reasons; the free-text reason from
    // the admin console is kept in our audit log instead.
    body.set("reason", "requested_by_customer")

    const response = await fetch(`${STRIPE_API_BASE}/refunds`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
    })

    if (!response.ok) {
      const text = await response.text()
      this.logger.error(
        `Stripe refund request failed (${response.status}): ${text}`,
      )
      return {
        id: "",
        accepted: false,
        message: text || `Refund rejected (${response.status})`,
      }
    }

    const refund = (await response.json()) as { id?: string; status?: string }
    return {
      id: refund.id ?? "",
      accepted: refund.status === "succeeded" || refund.status === "pending",
      message: input.reason,
    }
  }

  async fetchPayment(
    providerReference: string,
  ): Promise<PaymentDetails | null> {
    const response = await fetch(
      `${STRIPE_API_BASE}/checkout/sessions/${providerReference}`,
      {
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          Accept: "application/json",
        },
      },
    )
    if (!response.ok) {
      this.logger.warn(
        `Stripe could not fetch checkout session ${providerReference} (${response.status})`,
      )
      return null
    }

    const session = (await response.json()) as StripeCheckoutSession
    return {
      providerReference: session.id ?? providerReference,
      reference: session.metadata?.reference ?? null,
      state: mapStripePaymentStatus(session.payment_status),
      amount: session.amount_total,
      currency: session.currency?.toUpperCase(),
      paidAt: null,
    }
  }

  async parseWebhook(request: WebhookRequest): Promise<PaymentEvent[]> {
    const rawBody = request.rawBody.toString("utf8")
    this.verifySignature(rawBody, request.headers)

    let payload: unknown
    try {
      payload = JSON.parse(rawBody)
    } catch {
      throw new Error("Malformed webhook payload")
    }

    const events = extractEvents(payload)
    if (events.length === 0) {
      throw new Error("Webhook payload did not contain a payment event")
    }
    return events
  }

  /**
   * Verify the `Stripe-Signature` header.
   *
   * The header carries `t=<timestamp>,v1=<hex digest>` pairs. The digest is
   * the HMAC-SHA256 of `<timestamp>.<raw body>`; the comparison is constant
   * time and stale timestamps are rejected (replay protection).
   */
  private verifySignature(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): void {
    if (!this.webhookSecret) {
      throw new Error("Payment webhook secret is not configured")
    }

    const header =
      headers[SIGNATURE_HEADER] ?? headers[SIGNATURE_HEADER.toUpperCase()]
    if (!header) {
      throw new Error("Payment webhook signature is missing")
    }

    const parts = new Map<string, string[]>()
    for (const pair of header.split(",")) {
      const [key, value] = pair.split("=", 2)
      if (!key || !value) continue
      const list = parts.get(key) ?? []
      list.push(value)
      parts.set(key, list)
    }

    const timestamp = parts.get("t")?.[0]
    const signatures = parts.get("v1") ?? []
    if (!timestamp || signatures.length === 0) {
      throw new Error("Payment webhook signature is malformed")
    }

    const ageSeconds = Math.abs(Date.now() / 1000 - Number(timestamp))
    if (
      !Number.isFinite(ageSeconds) ||
      ageSeconds > SIGNATURE_TOLERANCE_SECONDS
    ) {
      throw new Error("Payment webhook signature is too old")
    }

    const expected = createHmac("sha256", this.webhookSecret)
      .update(`${timestamp}.${rawBody}`, "utf8")
      .digest("hex")

    const matches = signatures.some((candidate) => {
      const a = Buffer.from(expected)
      const b = Buffer.from(candidate)
      return a.length === b.length && timingSafeEqual(a, b)
    })

    if (!matches) {
      throw new Error("Payment webhook signature is invalid")
    }
  }
}

/** Map a Stripe payment status onto the canonical payment state. */
function mapStripePaymentStatus(status?: string): PaymentDetails["state"] {
  switch ((status ?? "").toLowerCase()) {
    case "paid":
    case "no_payment_required":
      return "paid"
    case "unpaid":
      return "pending"
    default:
      return "pending"
  }
}

/** Map a Stripe event type onto the canonical event type. */
function mapStripeEventType(type: string): PaymentEventType | null {
  switch (type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "payment_intent.succeeded":
      return "paid"
    case "checkout.session.expired":
    case "payment_intent.payment_failed":
    case "payment_intent.canceled":
      return "failed"
    case "charge.refunded":
      return "refunded"
    default:
      return null
  }
}

/** Flatten a Stripe webhook payload into canonical events. */
function extractEvents(payload: unknown): PaymentEvent[] {
  const root = asRecord(payload)
  if (!root) return []

  const type = typeof root.type === "string" ? root.type : ""
  const canonical = mapStripeEventType(type)
  if (!canonical) return []

  const object = asRecord(asRecord(root.data)?.object) ?? {}
  const metadata = asRecord(object.metadata) ?? {}
  const reference =
    (typeof metadata.reference === "string" ? metadata.reference : null) ??
    (typeof object.client_reference_id === "string"
      ? object.client_reference_id
      : null)
  if (!reference) return []

  const paymentIntent =
    typeof object.payment_intent === "string"
      ? object.payment_intent
      : (asRecord(object.payment_intent)?.id as string | undefined)

  const amount =
    typeof object.amount_total === "number"
      ? object.amount_total
      : typeof object.amount_received === "number"
        ? object.amount_received
        : typeof object.amount === "number"
          ? object.amount
          : undefined

  const currency =
    typeof object.currency === "string"
      ? object.currency.toUpperCase()
      : undefined

  const created = typeof root.created === "number" ? root.created : null

  return [
    {
      id: typeof root.id === "string" ? root.id : `${reference}:${type}`,
      reference,
      providerReference:
        paymentIntent ?? (typeof object.id === "string" ? object.id : null),
      type: canonical,
      amount,
      currency,
      occurredAt: created ? new Date(created * 1000).toISOString() : null,
      raw: payload,
    },
  ]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null
}
