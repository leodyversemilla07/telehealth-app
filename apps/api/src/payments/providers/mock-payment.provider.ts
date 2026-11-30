import type {
  CheckoutSession,
  CreateCheckoutInput,
  PaymentDetails,
  PaymentEvent,
  PaymentProvider,
  ProviderCapabilities,
  RefundInput,
  RefundResult,
  WebhookRequest,
} from "../payment-provider"

/** What the local test provider can do. */
export const MOCK_CAPABILITIES: ProviderCapabilities = {
  hostedCheckout: true,
  refunds: true,
  webhooks: false,
  manualConfirmation: true,
  testMode: true,
  supportedCurrencies: ["PHP", "USD", "EUR"],
  supportedMethods: ["test"],
}

/**
 * Local test provider.
 *
 * It emulates a hosted checkout inside the app: the patient confirms the
 * payment on an internal page and the provider marks it as paid. No external
 * calls, no real money.
 *
 * The capabilities make the difference explicit: `manualConfirmation` is
 * true here and false for every real gateway, so the API can offer the
 * confirm-procedure in the test flow only.
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock"
  readonly capabilities: ProviderCapabilities = MOCK_CAPABILITIES

  async createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession> {
    return {
      id: input.reference,
      checkoutUrl: `/patient/payments/checkout/${input.reference}`,
      expiresAt: null,
      state: "pending",
    }
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    return {
      id: `mock_refund_${input.providerReference}`,
      accepted: true,
      message: input.reason,
    }
  }

  async fetchPayment(
    providerReference: string,
  ): Promise<PaymentDetails | null> {
    return {
      providerReference,
      state: "pending",
    }
  }

  /**
   * The local provider does not receive webhooks — the confirmation happens
   * in the app instead.
   */
  async parseWebhook(_request: WebhookRequest): Promise<PaymentEvent[]> {
    throw new Error("The mock payment provider does not receive webhooks")
  }
}
