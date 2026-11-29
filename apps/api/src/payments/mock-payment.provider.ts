import { Injectable, Logger } from "@nestjs/common"
import type {
  CheckoutSession,
  CreateCheckoutInput,
  PaymentEvent,
  PaymentProvider,
  RefundInput,
  RefundResult,
} from "./payment-provider"

/**
 * Local payment provider used in development and tests.
 *
 * It performs no network calls: the "checkout" is an internal page and the
 * patient confirms the payment from the app itself. This keeps the whole
 * booking → payment → receipt flow testable without a gateway account, and
 * it is the default provider so a fresh checkout works out of the box.
 *
 * It is never usable in production — {@link PaymentsModule} refuses to wire
 * it when NODE_ENV=production.
 */
@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock"
  private readonly logger = new Logger(MockPaymentProvider.name)

  async createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession> {
    this.logger.log(
      `Mock checkout created for reference=${input.reference} amount=${input.amount}`,
    )
    return {
      id: `mock_${input.reference}`,
      checkoutUrl: `/patient/payments/checkout/${encodeURIComponent(input.reference)}`,
      expiresAt: null,
    }
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    return {
      id: `mock_refund_${input.providerReference}`,
      accepted: true,
      message: input.reason,
    }
  }

  /**
   * The mock provider has no webhook endpoint: the app confirms the payment
   * itself through `payments.mockPay`. The method exists so the provider
   * contract stays uniform (and so a future test double can be swapped in).
   */
  async parseWebhook(): Promise<PaymentEvent[]> {
    throw new Error("The mock payment provider does not receive webhooks")
  }
}
