import { createHmac, timingSafeEqual } from "node:crypto"
import { Injectable, Logger } from "@nestjs/common"
import type {
  CheckoutSession,
  CreateCheckoutInput,
  PaymentEvent,
  PaymentProvider,
  RefundInput,
  RefundResult,
} from "./payment-provider"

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
@Injectable()
export class PayMongoPaymentProvider implements PaymentProvider {
  readonly name = "paymongo"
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

    return { id, checkoutUrl, expiresAt: null }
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

  async parseWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<PaymentEvent[]> {
    this.verifySignature(rawBody, headers)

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

/**
 * Flatten a PayMongo webhook payload into normalized events.
 *
 * PayMongo nests the affected resource under `data.attributes.data`, and the
 * exact event type names differ per event family, so the type is matched
 * loosely: any type containing "paid"/"succeeded" means the money arrived.
 */
function extractEvents(payload: unknown): PaymentEvent[] {
  const root = asRecord(payload)
  if (!root) return []

  const data = asRecord(root.data)
  if (!data) return []

  const type = typeof data.type === "string" ? data.type.toLowerCase() : ""
  const attributes = asRecord(data.attributes) ?? {}
  const nested = asRecord(attributes.data)
  const nestedAttributes = asRecord(nested?.attributes) ?? {}

  const reference =
    readReference(attributes) ??
    readReference(nestedAttributes) ??
    readReference(root)

  if (!reference) return []

  return [
    {
      reference,
      type: type || "unknown",
      paid: /paid|succeeded|completed|settled/.test(type),
      failed: /failed|expired|cancel|denied|void/.test(type),
      refunded: /refund/.test(type),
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
