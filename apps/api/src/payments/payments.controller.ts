import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Logger,
  Param,
  Post,
  Req,
} from "@nestjs/common"
import { AllowAnonymous } from "@thallesp/nestjs-better-auth"
import type { Request } from "express"
import { ERROR_CODES } from "../common/errors/error-codes"
import type { PaymentEvent, PaymentProvider } from "./payment-provider"
import { getPaymentProviderDefinition } from "./payment-providers"
import { PaymentProvidersService } from "./payment-providers.service"
import { PaymentsService } from "./payments.service"

/**
 * Payment provider webhooks.
 *
 * The endpoint is provider-agnostic: the provider implementation verifies
 * the signature and normalizes the payload, so this controller only forwards
 * the raw body and the headers.
 *
 * Two routes are served:
 *
 * - `POST /api/payments/webhook` — the active provider.
 * - `POST /api/payments/webhook/:provider` — a named provider, so a
 *   deployment can receive the webhooks of several gateways at once (for
 *   example while migrating from PayMongo to Stripe).
 *
 * Webhooks are unauthenticated by design (the gateway has no session) — the
 * signature is the authentication. A webhook that fails verification is
 * rejected with 400 so the gateway stops retrying it.
 */
@Controller("payments")
export class PaymentsController {
  private readonly logger = new Logger(PaymentsController.name)

  constructor(
    private readonly payments: PaymentsService,
    private readonly providers: PaymentProvidersService,
  ) {}

  @Post("webhook")
  @HttpCode(200)
  // The gateway has no session — the request signature is the authentication.
  @AllowAnonymous()
  async webhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers() headers: Record<string, string | undefined>,
  ) {
    return this.handle(req, headers, this.providers.activeProviderId)
  }

  /** Webhook for a named provider (`paymongo`, `stripe`, …). */
  @Post("webhook/:provider")
  @HttpCode(200)
  @AllowAnonymous()
  async providerWebhook(
    @Param("provider") provider: string,
    @Req() req: Request & { rawBody?: Buffer },
    @Headers() headers: Record<string, string | undefined>,
  ) {
    return this.handle(req, headers, provider)
  }

  private async handle(
    req: Request & { rawBody?: Buffer },
    headers: Record<string, string | undefined>,
    providerId: string,
  ) {
    const id = providerId.trim().toLowerCase()
    if (!getPaymentProviderDefinition(id)) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_PROVIDER_UNKNOWN,
        message: `Unknown payment provider "${providerId}"`,
      })
    }

    const rawBody = req.rawBody?.toString("utf8")
    if (!rawBody) {
      throw new BadRequestException("Webhook body is empty")
    }

    let provider: PaymentProvider
    try {
      provider = this.providers.resolve(id)
    } catch (err) {
      // The gateway is known but not configured (missing credentials) — a
      // deployment problem, not a delivery problem, so the gateway must not
      // retry forever.
      this.logger.error(
        `Cannot handle the ${id} webhook: ${
          err instanceof Error ? err.message : "unknown error"
        }`,
      )
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_PROVIDER_UNKNOWN,
        message: `The payment provider "${id}" is not configured`,
      })
    }

    let events: PaymentEvent[]
    try {
      events = await provider.parseWebhook({
        rawBody: req.rawBody as Buffer,
        headers,
      })
    } catch (err) {
      this.logger.warn(
        `Rejected ${id} webhook: ${
          err instanceof Error ? err.message : "unknown error"
        }`,
      )
      throw new BadRequestException(
        err instanceof Error ? err.message : "Invalid webhook",
      )
    }

    const results = await this.payments.applyWebhookEvents(events)
    this.logger.log(
      `Applied ${results.filter((result) => result.applied).length} of ${results.length} payment events`,
    )
    return { received: results.length, results }
  }
}
