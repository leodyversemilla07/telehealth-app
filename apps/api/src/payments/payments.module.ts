import { Logger, Module, type OnModuleInit } from "@nestjs/common"
import { AuditLogsModule } from "../audit-logs/audit-logs.module"
import { PrismaModule } from "../prisma/prisma.module"
import { TrpcModule } from "../trpc/trpc.module"
import type { PaymentProvider } from "./payment-provider"
import {
  createPaymentProvider,
  DEFAULT_PAYMENT_PROVIDER,
  getPaymentProviderDefinition,
} from "./payment-providers"
import { PaymentProvidersService } from "./payment-providers.service"
import { PaymentsController } from "./payments.controller"
import { PaymentsRouter } from "./payments.router"
import { PaymentsService } from "./payments.service"

/**
 * Payments module.
 *
 * The gateway is chosen by configuration and resolved through the provider
 * registry (`payment-providers.ts`), so this module contains no
 * gateway-specific code:
 *
 * - `mock`    (default) — local checkout page, no external calls. Handy for
 *              development and demos; refused in production unless the
 *              operator explicitly opts in with PAYMENTS_ALLOW_MOCK=true.
 * - `paymongo` — the Philippine gateway (GCash, Maya, cards).
 * - `stripe`   — international cards and wallets.
 *
 * Every provider is built through the registry, which refuses to build a
 * provider whose credentials are missing.
 */
@Module({
  imports: [PrismaModule, AuditLogsModule, TrpcModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    PaymentsRouter,
    PaymentProvidersService,
    {
      // The gateway credentials are configuration, not injectable services —
      // build the provider from the environment through the registry.
      provide: "PAYMENT_PROVIDER",
      useFactory: (): PaymentProvider => {
        const id = (
          process.env.PAYMENTS_PROVIDER ?? DEFAULT_PAYMENT_PROVIDER
        ).toLowerCase()
        const definition = getPaymentProviderDefinition(id)
        if (!definition) {
          throw new Error(
            `Unknown PAYMENTS_PROVIDER "${id}" — see the provider registry`,
          )
        }

        const isProduction = process.env.NODE_ENV === "production"
        const allowMockInProduction =
          (process.env.PAYMENTS_ALLOW_MOCK ?? "false").toLowerCase() === "true"

        if (
          definition.capabilities.testMode &&
          isProduction &&
          !allowMockInProduction
        ) {
          // A production deployment must charge real money through a gateway;
          // the test provider would let anyone mark a payment as paid. Demo
          // deployments can opt in explicitly (the UI labels those payments
          // as test mode).
          throw new Error(
            `PAYMENTS_PROVIDER=${id} is not allowed in production — configure a real payment gateway (or set PAYMENTS_ALLOW_MOCK=true for a demo deployment)`,
          )
        }

        return createPaymentProvider(id, process.env)
      },
    },
    {
      provide: "PAYMENT_PROVIDER_ID",
      useFactory: () =>
        (
          process.env.PAYMENTS_PROVIDER ?? DEFAULT_PAYMENT_PROVIDER
        ).toLowerCase(),
    },
    {
      provide: "PAYMENT_CURRENCY",
      useFactory: () => (process.env.PAYMENTS_CURRENCY ?? "PHP").toUpperCase(),
    },
    {
      provide: "PAYMENT_WEB_URL",
      useFactory: () =>
        process.env.WEB_APP_URL ??
        process.env.NEXT_PUBLIC_APP_URL ??
        "http://localhost:3000",
    },
  ],
  exports: [PaymentsService, PaymentProvidersService],
})
export class PaymentsModule implements OnModuleInit {
  private readonly logger = new Logger(PaymentsModule.name)

  constructor(private readonly payments: PaymentsService) {}

  onModuleInit() {
    // Log the active provider so an operator can see it in the boot log.
    const capabilities = this.payments.activeCapabilities
    if (capabilities.testMode && process.env.NODE_ENV === "production") {
      this.logger.warn(
        "Payments are running in TEST MODE (local test provider) — no real money is charged. Configure a real payment gateway before taking payments.",
      )
      return
    }
    this.logger.log(
      `Payments provider: ${this.payments.listProviders().find((p) => p.active)?.label ?? "unknown"}`,
    )
  }
}
