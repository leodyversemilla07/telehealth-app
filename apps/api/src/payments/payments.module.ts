import { Logger, Module, type OnModuleInit } from "@nestjs/common"
import { AuditLogsModule } from "../audit-logs/audit-logs.module"
import { PrismaModule } from "../prisma/prisma.module"
import { TrpcModule } from "../trpc/trpc.module"
import { MockPaymentProvider } from "./mock-payment.provider"
import type { PaymentProvider } from "./payment-provider"
import { PaymentsController } from "./payments.controller"
import { PaymentsRouter } from "./payments.router"
import { PaymentsService } from "./payments.service"
import { PayMongoPaymentProvider } from "./paymongo-payment.provider"

/**
 * Payments module.
 *
 * The provider is chosen by configuration:
 *
 * - `mock`    (default) — local checkout page, no external calls. Handy for
 *              development and demos; refused in production unless the
 *              operator explicitly opts in with PAYMENTS_ALLOW_MOCK=true.
 * - `paymongo` — the Philippine gateway (GCash, Maya, cards) used in
 *              production. Requires PAYMONGO_SECRET_KEY.
 *
 * The provider is provided under the `PAYMENT_PROVIDER` token so the service
 * stays independent of the concrete gateway.
 */
@Module({
  imports: [PrismaModule, AuditLogsModule, TrpcModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    PaymentsRouter,
    MockPaymentProvider,
    {
      // The gateway credentials are configuration, not injectable services —
      // build the provider from the environment.
      provide: PayMongoPaymentProvider,
      useFactory: () =>
        new PayMongoPaymentProvider(
          process.env.PAYMONGO_SECRET_KEY ?? "",
          process.env.PAYMONGO_WEBHOOK_SECRET ?? "",
        ),
    },
    {
      provide: "PAYMENT_PROVIDER",
      inject: [MockPaymentProvider, PayMongoPaymentProvider],
      useFactory: (
        mock: MockPaymentProvider,
        paymongo: PayMongoPaymentProvider,
      ): PaymentProvider => {
        const provider = (process.env.PAYMENTS_PROVIDER ?? "mock").toLowerCase()
        const isProduction = process.env.NODE_ENV === "production"
        const allowMockInProduction =
          (process.env.PAYMENTS_ALLOW_MOCK ?? "false").toLowerCase() === "true"

        if (provider === "paymongo") {
          const secretKey = process.env.PAYMONGO_SECRET_KEY
          if (!secretKey) {
            throw new Error(
              "PAYMONGO_SECRET_KEY is required when PAYMENTS_PROVIDER=paymongo",
            )
          }
          return paymongo
        }

        if (provider !== "mock") {
          throw new Error(
            `Unknown PAYMENTS_PROVIDER "${provider}" — use "mock" or "paymongo"`,
          )
        }

        if (isProduction && !allowMockInProduction) {
          // A production deployment must charge real money through a gateway;
          // the mock provider would let anyone mark a payment as paid. Demo
          // deployments can opt in explicitly (the UI labels those payments
          // as test mode).
          throw new Error(
            "PAYMENTS_PROVIDER=mock is not allowed in production — configure PAYMENTS_PROVIDER=paymongo (or set PAYMENTS_ALLOW_MOCK=true for a demo deployment)",
          )
        }

        return mock
      },
    },
    {
      provide: "PAYMENT_PROVIDER_NAME",
      inject: ["PAYMENT_PROVIDER"],
      useFactory: (provider: PaymentProvider) => provider.name,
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
  exports: [PaymentsService],
})
export class PaymentsModule implements OnModuleInit {
  private readonly logger = new Logger(PaymentsModule.name)

  constructor(private readonly payments: PaymentsService) {}

  onModuleInit() {
    // Log the active provider so an operator can see it in the boot log.
    const provider = this.payments.paymentProvider.name
    if (provider === "mock" && process.env.NODE_ENV === "production") {
      this.logger.warn(
        "Payments are running in TEST MODE (mock provider) — no real money is charged. Set PAYMENTS_PROVIDER=paymongo before taking real payments.",
      )
      return
    }
    this.logger.log(`Payments provider: ${provider}`)
  }
}
