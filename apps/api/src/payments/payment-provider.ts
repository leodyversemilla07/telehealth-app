/**
 * Payment provider contract (provider-agnostic).
 *
 * The consultation fee is collected through an external gateway. Everything
 * the rest of the app needs is expressed here as a canonical model, so
 * adding or swapping a gateway never changes the booking flow:
 *
 * - The amount is always derived server-side from the doctor's listed price.
 * - The provider never sees clinical data: the checkout carries a reference
 *   and a description only.
 * - Every provider translates its own API and webhook payloads into the
 *   canonical {@link PaymentEvent} / {@link PaymentDetails} shapes, so the
 *   service applies events without knowing which gateway sent them.
 *
 * Adding a gateway means writing ONE adapter that implements this interface
 * and registering it in `payment-providers.ts` — no other file changes.
 */

/**
 * Canonical payment state.
 *
 * Maps 1:1 onto the `PaymentStatus` enum of the database so the service can
 * apply a provider event without a per-provider mapping table.
 */
export type PaymentState =
  | "pending"
  | "paid"
  | "failed"
  | "refunded"
  | "cancelled"

/** What a canonical webhook event means. */
export type PaymentEventType =
  | "paid"
  | "failed"
  | "refunded"
  | "pending"
  | "expired"

export interface CheckoutLine {
  /** Name shown to the patient on the gateway's checkout page. */
  name: string
  /** Amount in the currency's minor unit (e.g. centavos for PHP). */
  amount: number
  /** Number of units (always 1 for a consultation fee). */
  quantity: number
}

export interface CreateCheckoutInput {
  /** Our payment reference — echoed back on the checkout and in webhooks. */
  reference: string
  /** Amount in minor units (centavos). */
  amount: number
  /** ISO 4217 currency code (e.g. "PHP"). */
  currency: string
  /** Short description shown on the checkout page. */
  description: string
  /** Where the patient returns after paying. */
  successUrl: string
  /** Where the patient returns when they abandon the payment. */
  cancelUrl: string
  /** Patient details for the receipt (no clinical data). */
  customer: {
    email: string
    name?: string | null
  }
  /** Free-form metadata echoed back in webhooks. */
  metadata?: Record<string, string>
}

export interface CheckoutSession {
  /** The provider's own identifier for this checkout session. */
  id: string
  /** URL the patient is redirected to in order to pay. */
  checkoutUrl: string
  /** Expiry timestamp, when the provider enforces one. */
  expiresAt?: Date | null
  /** The state the provider reports right after creating the session. */
  state?: PaymentState
}

export interface RefundInput {
  /** The provider's checkout session id (or payment id). */
  providerReference: string
  /** Amount to refund in minor units. Omit for a full refund. */
  amount?: number
  /** Why the money is being returned. */
  reason: string
}

export interface RefundResult {
  /** The provider's refund identifier. */
  id: string
  /** Whether the provider accepted the refund request. */
  accepted: boolean
  /** Provider message (e.g. "refund not allowed after 90 days"). */
  message?: string
}

/**
 * The canonical state of a payment as the provider sees it.
 *
 * Returned by {@link PaymentProvider.fetchPayment}, which lets the app
 * reconcile a payment whose webhook was never delivered (gateways usually do
 * not replay missed webhooks).
 */
export interface PaymentDetails {
  /** The provider's identifier for the payment/session. */
  providerReference: string
  /** Our payment reference, when the provider echoes it back. */
  reference?: string | null
  /** The canonical state. */
  state: PaymentState
  /** Amount in minor units. */
  amount?: number
  /** ISO 4217 currency code. */
  currency?: string
  /** When the payment was settled. */
  paidAt?: string | null
}

/**
 * A normalized provider event. The service applies it to a payment row;
 * providers translate their own webhook payloads into this shape.
 */
export interface PaymentEvent {
  /**
   * The provider's event id.
   *
   * Webhook deliveries are at-least-once, so the id is used to skip an event
   * that was already applied.
   */
  id: string
  /** Our payment reference (from the checkout metadata). */
  reference: string
  /** The provider's own identifier for the payment/session. */
  providerReference?: string | null
  /** What the event means, in canonical terms. */
  type: PaymentEventType
  /** Amount in minor units, when the provider reports one. */
  amount?: number
  /** ISO 4217 currency code, when the provider reports one. */
  currency?: string
  /** When the event happened (ISO 8601). */
  occurredAt?: string | null
  /** Provider-specific payload for auditing. */
  raw?: unknown
}

/**
 * What a provider can do.
 *
 * The service asks for capabilities instead of comparing provider names, so
 * a new gateway only has to declare what it supports.
 */
export interface ProviderCapabilities {
  /** The provider offers a hosted checkout page. */
  hostedCheckout: boolean
  /** The provider can refund a settled payment. */
  refunds: boolean
  /** The provider delivers signed webhooks. */
  webhooks: boolean
  /**
   * The patient may confirm the payment from the app (the local test
   * provider). Real gateways never allow this.
   */
  manualConfirmation: boolean
  /** The provider runs in test mode (no real money moves). */
  testMode: boolean
  /** Currencies the provider can charge, in ISO 4217. */
  supportedCurrencies: string[]
  /** Payment methods the provider supports (e.g. "gcash", "card"). */
  supportedMethods: string[]
}

/** The raw webhook request handed to a provider adapter. */
export interface WebhookRequest {
  /** The exact bytes the gateway sent (signatures cover them). */
  rawBody: Buffer
  /** The request headers (lower-cased names). */
  headers: Record<string, string | undefined>
}

export interface PaymentProvider {
  /** Stable provider id stored on the payment row ("mock", "paymongo"). */
  readonly name: string
  /** What this provider supports. */
  readonly capabilities: ProviderCapabilities
  /** Create a checkout session and return the URL to redirect the patient to. */
  createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession>
  /** Request a refund for a settled payment. */
  refund(input: RefundInput): Promise<RefundResult>
  /**
   * Re-fetch the current state of a payment from the provider.
   *
   * Gateways usually do not replay missed webhooks, so this is the way to
   * reconcile a payment whose event never arrived.
   */
  fetchPayment(providerReference: string): Promise<PaymentDetails | null>
  /**
   * Verify and normalize an incoming webhook.
   * Throws when the signature does not match.
   */
  parseWebhook(request: WebhookRequest): Promise<PaymentEvent[]>
}
