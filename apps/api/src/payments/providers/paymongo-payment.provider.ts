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

const PAYMONGO_API_BASE = "https://api.paymongo.com/v1"

/**
 * Headers PayMongo may use to carry the webhook signature.
 *
 * The gateway has used more than one header name for the signature; all
 * known variants are accepted and the value is compared against the
 * HMAC-SHA256 of the raw body in both base64 and hex encoding.
 */
const SIGNATURE_HEADERS = [
  "x-pm-signature",
  "x-paymongo-signature",
  "paymongo-signature",
  "awhm-pm-signature",
  "x-webhook-signature",
]

interface PayMongoCheckoutResponse {
  data?: {
    id?: string
    attributes?: {
      checkout_url?: string
    }
  }
}

/** What PayMongo can do. */
export const PAYMONGO_CAPABILITIES: ProviderCapabilities = {
  hostedCheckout: true,
  refunds: true,
  webhooks: true,
  manualConfirmation: false,
  testMode: false,
  supportedCurrencies: ["PHP", "USD"],
  supportedMethods: ["gcash", "maya", "card", "qrph"],
}

/**
 * PayMongo payment provider (https://paymongo.com).
 *
 * PayMongo is the payment gateway used in the Philippines (GCash, Maya,
 * cards). Only the checkout-session endpoints are used; the consultation fee
 * is charged before the consultation happens.
 *
 * Webhooks are authenticated with an HMAC-SHA256 signature over the raw
 * request body. The signature is compared in constant time.
 */
export class PayMongoPaymentProvider implements PaymentProvider {
  readonly name = "paymongo"
  readonly capabilities: ProviderCapabilities = PAYMONGO_CAPABILITIES
  private readonly logger = new Logger(PayMongoPaymentProvider.name)

  constructor(
    private readonly secretKey: string,
    private readonly webhookSecret: string,
  ) {}

  private get authHeader(): string {
    return `Basic ${Buffer.from(`${this.secretKey}:`).toString("base64")}`
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession> {
    const response = await fetch(`${PAYMONGO_API_BASE}/checkout_sessions`, {
      method: "POST",
      headers: {
        Authorization: this.authHeader,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        data: {
          attributes: {
            billing: {
              email: input.customer.email,
              ...(input.customer.name ? { name: input.customer.name } : {}),
            },
            description: input.description,
            cancel_url: input.cancelUrl,
            success_url: input.successUrl,
            line_items: [
              {
                currency: input.currency,
                amount: input.amount,
                name: input.description,
                quantity: 1,
              },
            ],
            // PayMongo echoes the metadata back in the webhook payload, which
            // is how we match an event to our payment row.
            metadata: {
              reference: input.reference,
              ...(input.metadata ?? {}),
            },
            send_email_receipt: false,
          },
        },
      }),
    })

    if (!response.ok) {
      const body = await response.text()
      this.logger.error(
        `PayMongo checkout creation failed (${response.status}): ${body}`,
      )
      throw new Error(
        `Payment provider rejected the checkout (${response.status})`,
      )
    }

    const payload = (await response.json()) as PayMongoCheckoutResponse
    const id = payload.data?.id
    const checkoutUrl = payload.data?.attributes?.checkout_url
    if (!id || !checkoutUrl) {
      throw new Error("Payment provider returned an incomplete checkout")
    }

    return { id, checkoutUrl, expiresAt: null, state: "pending" }
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    // PayMongo refunds a checkout session through its refund endpoint.
    const response = await fetch(
      `${PAYMONGO_API_BASE}/checkout_sessions/${input.providerReference}/refunds`,
      {
        method: "POST",
        headers: {
          Authorization: this.authHeader,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          data: {
            attributes: {
              amount: input.amount,
              reason: input.reason,
            },
          },
        }),
      },
    )

    if (!response.ok) {
      const body = await response.text()
      this.logger.error(
        `PayMongo refund request failed (${response.status}): ${body}`,
      )
      return {
        id: "",
        accepted: false,
        message: body || `Refund rejected (${response.status})`,
      }
    }

    const payload = (await response.json()) as {
      data?: { id?: string }
    }
    return {
      id: payload.data?.id ?? "",
      accepted: true,
      message: input.reason,
    }
  }

  /**
   * Re-fetch a checkout session.
   *
   * PayMongo does not replay missed webhooks, so this is the only way to
   * learn that a payment actually succeeded.
   */
  async fetchPayment(
    providerReference: string,
  ): Promise<PaymentDetails | null> {
    const response = await fetch(
      `${PAYMONGO_API_BASE}/checkout_sessions/${providerReference}`,
      {
        headers: {
          Authorization: this.authHeader,
          Accept: "application/json",
        },
      },
    )
    if (!response.ok) {
      this.logger.warn(
        `PayMongo could not fetch checkout session ${providerReference} (${response.status})`,
      )
      return null
    }

    const payload = (await response.json()) as {
      data?: {
        id?: string
        attributes?: {
          metadata?: { reference?: string }
          payment_intent?: {
            id?: string
            attributes?: { amount?: number; currency?: string; status?: string }
          }
          payments?: Array<{
            attributes?: { amount?: number; currency?: string; status?: string }
          }>
        }
      }
    }

    const attributes = payload.data?.attributes
    const intent = attributes?.payment_intent?.attributes
    const payment = attributes?.payments?.[0]?.attributes
    const status = (intent?.status ?? payment?.status ?? "").toLowerCase()

    return {
      providerReference: payload.data?.id ?? providerReference,
      reference: attributes?.metadata?.reference ?? null,
      state: mapPayMongoStatus(status),
      amount: intent?.amount ?? payment?.amount,
      currency: intent?.currency ?? payment?.currency,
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
   * Verify the HMAC-SHA256 signature of the raw body.
   *
   * The signature is accepted in base64 or hex encoding; the comparison is
   * constant time. A webhook without a configured secret is rejected —
   * accepting unsigned webhooks would let anyone mark a payment as paid.
   */
  private verifySignature(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): void {
    if (!this.webhookSecret) {
      throw new Error("Payment webhook secret is not configured")
    }

    const provided = SIGNATURE_HEADERS.map(
      (name) => headers[name] ?? headers[name.toUpperCase()],
    ).find((value) => typeof value === "string" && value.length > 0)

    if (!provided) {
      throw new Error("Payment webhook signature is missing")
    }

    const digest = createHmac("sha256", this.webhookSecret)
      .update(rawBody, "utf8")
      .digest()
    const expected = [digest.toString("base64"), digest.toString("hex")]

    const matches = expected.some((candidate) => {
      const a = Buffer.from(candidate)
      const b = Buffer.from(provided)
      return a.length === b.length && timingSafeEqual(a, b)
    })

    if (!matches) {
      throw new Error("Payment webhook signature is invalid")
    }
  }
}

/** Map a PayMongo status onto the canonical payment state. */
function mapPayMongoStatus(status: string): PaymentDetails["state"] {
  if (/paid|succeeded|completed|settled|active/.test(status)) return "paid"
  if (/refund/.test(status)) return "refunded"
  if (/fail|expired|cancel|denied|void/.test(status)) return "failed"
  return "pending"
}

/** Map a PayMongo event type onto the canonical event type. */
function mapPayMongoEventType(type: string): PaymentEventType | null {
  if (/refund/.test(type)) return "refunded"
  if (/paid|succeeded|completed|settled/.test(type)) return "paid"
  if (/fail|expired|cancel|denied|void/.test(type)) return "failed"
  if (/pending|processing|awaiting/.test(type)) return "pending"
  return null
}

/**
 * Flatten a PayMongo webhook payload into normalized events.
 *
 * PayMongo nests the affected resource under `data.attributes.data`, and the
 * exact event type names differ per event family, so the type is matched
 * loosely and then mapped onto the canonical event types.
 */
function extractEvents(payload: unknown): PaymentEvent[] {
  const root = asRecord(payload)
  if (!root) return []

  const data = asRecord(root.data)
  if (!data) return []

  const rawType =
    typeof asRecord(data.attributes)?.type === "string"
      ? (asRecord(data.attributes)?.type as string)
      : typeof data.type === "string"
        ? data.type
        : ""
  const type = rawType.toLowerCase()
  const attributes = asRecord(data.attributes) ?? {}
  const nested = asRecord(attributes.data)
  const nestedAttributes = asRecord(nested?.attributes) ?? {}

  const reference =
    readReference(attributes) ??
    readReference(nestedAttributes) ??
    readReference(root)

  if (!reference) return []

  const canonical = mapPayMongoEventType(type)
  if (!canonical) return []

  const intent = asRecord(nestedAttributes.payment_intent)
  const intentAttributes = asRecord(intent?.attributes) ?? {}
  const payment = asRecord(
    (nestedAttributes.payments as unknown[] | undefined)?.[0],
  )
  const paymentAttributes = asRecord(payment?.attributes) ?? {}

  const createdAt = attributes.created_at

  return [
    {
      id: typeof data.id === "string" ? data.id : `${reference}:${type}`,
      reference,
      providerReference:
        (typeof nested?.id === "string" ? nested.id : null) ??
        (typeof intent?.id === "string" ? intent.id : null),
      type: canonical,
      amount:
        typeof intentAttributes.amount === "number"
          ? intentAttributes.amount
          : typeof paymentAttributes.amount === "number"
            ? paymentAttributes.amount
            : undefined,
      currency:
        typeof intentAttributes.currency === "string"
          ? intentAttributes.currency
          : typeof paymentAttributes.currency === "string"
            ? paymentAttributes.currency
            : undefined,
      occurredAt:
        typeof createdAt === "number"
          ? new Date(createdAt * 1000).toISOString()
          : null,
      raw: payload,
    },
  ]
}

/** Find the payment reference inside a metadata object (or a plain field). */
function readReference(record: Record<string, unknown>): string | null {
  const metadata = asRecord(record.metadata)
  const fromMetadata =
    typeof metadata?.reference === "string" ? metadata.reference : null
  if (fromMetadata) return fromMetadata
  return typeof record.reference === "string" ? record.reference : null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null
}
