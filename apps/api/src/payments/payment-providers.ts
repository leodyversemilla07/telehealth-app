import type { PaymentProvider, ProviderCapabilities } from "./payment-provider"
import {
  MOCK_CAPABILITIES,
  MockPaymentProvider,
} from "./providers/mock-payment.provider"
import {
  PAYMONGO_CAPABILITIES,
  PayMongoPaymentProvider,
} from "./providers/paymongo-payment.provider"
import {
  STRIPE_CAPABILITIES,
  StripePaymentProvider,
} from "./providers/stripe-payment.provider"

/**
 * The payment provider registry.
 *
 * This is the ONLY place that knows which gateways exist. The service, the
 * router and the controller work with the {@link PaymentProvider} interface
 * alone, so a new gateway is added by:
 *
 *   1. writing an adapter that implements `PaymentProvider`,
 *   2. adding a definition here (id, required env vars, factory).
 *
 * The module deliberately has no Nest dependencies: the environment
 * validation imports it to check the configuration of the active provider.
 */
export interface PaymentProviderDefinition {
  /** Stable id used in the configuration and stored on the payment row. */
  id: string
  /** Human-readable name for the admin console and the boot log. */
  label: string
  /**
   * What the provider supports. The service reads these instead of
   * comparing provider names, so a new gateway only has to declare them.
   */
  capabilities: ProviderCapabilities
  /**
   * Environment variables the provider needs. The API refuses to boot when
   * the active provider is missing one of them.
   */
  requiredEnv: string[]
  /** Build the provider from the environment. */
  create(env: NodeJS.ProcessEnv): PaymentProvider
}

/**
 * The available gateways.
 *
 * - `mock`    — a local test checkout, no external calls (development/demos)
 * - `paymongo` — the Philippine gateway (GCash, Maya, cards)
 * - `stripe`  — international cards/wallets
 */
export const PAYMENT_PROVIDERS: Record<string, PaymentProviderDefinition> = {
  mock: {
    id: "mock",
    label: "Local test checkout",
    capabilities: MOCK_CAPABILITIES,
    requiredEnv: [],
    create: () => new MockPaymentProvider(),
  },
  paymongo: {
    id: "paymongo",
    label: "PayMongo (GCash, Maya, cards)",
    capabilities: PAYMONGO_CAPABILITIES,
    requiredEnv: ["PAYMONGO_SECRET_KEY", "PAYMONGO_WEBHOOK_SECRET"],
    create: (env) =>
      new PayMongoPaymentProvider(
        env.PAYMONGO_SECRET_KEY ?? "",
        env.PAYMONGO_WEBHOOK_SECRET ?? "",
      ),
  },
  stripe: {
    id: "stripe",
    label: "Stripe (cards, wallets)",
    capabilities: STRIPE_CAPABILITIES,
    requiredEnv: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"],
    create: (env) =>
      new StripePaymentProvider(
        env.STRIPE_SECRET_KEY ?? "",
        env.STRIPE_WEBHOOK_SECRET ?? "",
      ),
  },
}

/** The provider id used when nothing is configured. */
export const DEFAULT_PAYMENT_PROVIDER = "mock"

/** Every registered provider id. */
export function listPaymentProviderIds(): string[] {
  return Object.keys(PAYMENT_PROVIDERS)
}

/** The definition of a provider, or undefined when it is unknown. */
export function getPaymentProviderDefinition(
  id: string,
): PaymentProviderDefinition | undefined {
  return PAYMENT_PROVIDERS[id.toLowerCase()]
}

/**
 * Build a provider from its id.
 *
 * Throws when the provider is unknown or when its configuration is missing —
 * a half-configured gateway must never silently fall back to another one.
 */
export function createPaymentProvider(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): PaymentProvider {
  const definition = getPaymentProviderDefinition(id)
  if (!definition) {
    throw new Error(
      `Unknown payment provider "${id}" — available: ${listPaymentProviderIds().join(", ")}`,
    )
  }
  const missing = definition.requiredEnv.filter((key) => !env[key])
  if (missing.length > 0) {
    throw new Error(
      `Payment provider "${definition.id}" requires ${missing.join(", ")}`,
    )
  }
  return definition.create(env)
}

/**
 * The environment variables a provider needs — used by the configuration
 * validation so the rules live with the provider, not in the env schema.
 */
export function requiredEnvForProvider(id: string): string[] {
  return getPaymentProviderDefinition(id)?.requiredEnv ?? []
}

/**
 * The capabilities of a provider, by id.
 *
 * Used to describe payments that were created while a different provider
 * was active: a PayMongo payment stays "live" even after the deployment
 * switched to Stripe.
 */
export function capabilitiesForProvider(
  id: string,
): ProviderCapabilities | undefined {
  return getPaymentProviderDefinition(id)?.capabilities
}

/**
 * The human-readable label of a provider ("PayMongo (GCash, Maya, cards)").
 */
export function labelForProvider(id: string): string {
  return (
    getPaymentProviderDefinition(id)?.label ??
    id.charAt(0).toUpperCase() + id.slice(1)
  )
}
