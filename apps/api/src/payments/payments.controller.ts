import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Logger,
  Post,
  Req,
} from "@nestjs/common"
import { AllowAnonymous } from "@thallesp/nestjs-better-auth"
import type { Request } from "express"
import type { PaymentEvent } from "./payment-provider"
import { PaymentsService } from "./payments.service"

/**
 * Payment provider webhooks.
 *
 * The endpoint is provider-agnostic: the provider implementation verifies
 * the signature and normalizes the payload, so this controller only forwards
 * the raw body and the headers.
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
    @Inject("PAYMENT_PROVIDER_NAME") private readonly providerName: string,
  ) {}

  @Post("webhook")
  @HttpCode(200)
  // The gateway has no session — the request signature is the authentication.
  @AllowAnonymous()
  async webhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers() headers: Record<string, string | undefined>,
  ) {
    const rawBody = req.rawBody?.toString("utf8")
    if (!rawBody) {
      throw new BadRequestException("Webhook body is empty")
    }

    let events: PaymentEvent[]
    try {
      events = await this.payments.paymentProvider.parseWebhook(
        rawBody,
        headers,
      )
    } catch (err) {
      this.logger.warn(
        `Rejected ${this.providerName} webhook: ${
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
