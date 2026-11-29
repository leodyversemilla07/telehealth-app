/**
 * Payment provider contract.
 *
 * The consultation fee is collected through an external gateway (PayMongo in
 * production, a local mock in development and tests). Everything the rest of
 * the app needs is expressed here so switching providers never changes the
 * booking flow:
 *
 * - The amount is always derived server-side from the doctor's listed price.
 * - The provider never sees clinical data: the checkout carries a reference
 *   and a description only.
 * - Webhooks are verified by the provider implementation before they are
 *   normalized into {@link PaymentEvent}s.
 */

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
 * A normalized provider event. The service applies it to a payment row;
 * providers translate their own webhook payloads into this shape.
 */
export interface PaymentEvent {
  /** Our payment reference (from the checkout metadata). */
  reference: string
  /** The provider's event type, lower-cased (e.g. "checkout_session.paid"). */
  type: string
  /** Whether the event means "the money arrived". */
  paid: boolean
  /** Whether the event means "the payment failed or expired". */
  failed: boolean
  /** Whether the event means "the payment was refunded". */
  refunded: boolean
  /** Provider-specific payload for auditing. */
  raw?: unknown
}

export interface PaymentProvider {
  /** Stable provider id stored on the payment row ("mock", "paymongo"). */
  readonly name: string
  /** Create a checkout session and return the URL to redirect the patient to. */
  createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession>
  /** Request a refund for a settled payment. */
  refund(input: RefundInput): Promise<RefundResult>
  /**
   * Verify and normalize an incoming webhook.
   * Throws when the signature does not match.
   */
  parseWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<PaymentEvent[]>
}
