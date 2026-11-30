import { Inject, Injectable } from "@nestjs/common"
import type { PaymentProvider, ProviderCapabilities } from "./payment-provider"
import {
  createPaymentProvider,
  getPaymentProviderDefinition,
  listPaymentProviderIds,
} from "./payment-providers"

/** A provider as exposed to the API clients (admin console / diagnostics). */
export interface PaymentProviderInfo {
  /** The provider id ("mock", "paymongo", "stripe"). */
  id: string
  /** Human-readable label. */
  label: string
  /** Whether this provider is the active one. */
  active: boolean
  /** What the provider supports. */
  capabilities: ProviderCapabilities
}

/**
 * Runtime access to the payment providers.
 *
 * Wraps the static registry (`payment-providers.ts`) so the rest of the app
 * can ask for "the active provider" or "the provider named paymongo"
 * without knowing how gateways are built or which environment variables
 * they need.
 */
@Injectable()
export class PaymentProvidersService {
  private readonly instances = new Map<string, PaymentProvider>()

  constructor(
    @Inject("PAYMENT_PROVIDER")
    private readonly activeProvider: PaymentProvider,
    @Inject("PAYMENT_PROVIDER_ID") private readonly activeId: string,
    @Inject("PAYMENT_CURRENCY") private readonly currency: string,
  ) {
    this.instances.set(this.activeProvider.name, this.activeProvider)
  }

  /** The provider the deployment is configured to use. */
  get active(): PaymentProvider {
    return this.activeProvider
  }

  /** The id of the active provider. */
  get activeProviderId(): string {
    return this.activeId
  }

  /** The currency every checkout is created in. */
  get paymentCurrency(): string {
    return this.currency
  }

  /**
   * Resolve a provider by id.
   *
   * The active provider is the instance built at boot; other gateways (for
   * example a webhook of a gateway that is not active yet, during a
   * migration) are built on demand.
   *
   * Throws when the provider is unknown or misconfigured — a webhook for an
   * unknown gateway must fail loudly instead of being silently ignored.
   */
  resolve(id: string): PaymentProvider {
    const key = id.trim().toLowerCase()
    const cached = this.instances.get(key)
    if (cached) return cached
    const provider = createPaymentProvider(key, process.env)
    this.instances.set(key, provider)
    return provider
  }
  /** Every known provider with its capabilities. */
  describe(): PaymentProviderInfo[] {
    return listPaymentProviderIds().map((id) => {
      const definition = getPaymentProviderDefinition(id)
      return {
        id,
        label: definition?.label ?? id,
        active: id === this.activeId,
        capabilities: definition?.capabilities ?? {
          hostedCheckout: false,
          refunds: false,
          webhooks: false,
          manualConfirmation: false,
          testMode: false,
          supportedCurrencies: [],
          supportedMethods: [],
        },
      }
    })
  }
}
