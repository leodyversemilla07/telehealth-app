import { BadRequestException, Injectable, Logger } from "@nestjs/common"
import {
  Ctx,
  Input,
  Mutation,
  Query,
  Router,
  UseMiddlewares,
} from "nestjs-trpc"
import { ERROR_CODES } from "../common/errors/error-codes"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware"
import { RolesMiddleware } from "../trpc/middlewares/roles.middleware"
import type {
  ConfirmPaymentInput,
  CreateCheckoutInput,
  ListPaymentsInput,
  PaymentIdInput,
  RefundPaymentInput,
} from "./payments.contracts"
import {
  confirmPaymentInput,
  createCheckoutInput,
  listPaymentsInput,
  paymentIdInput,
  refundPaymentInput,
} from "./payments.contracts"
import { PaymentsService } from "./payments.service"

/**
 * tRPC router for consultation payments.
 *
 * The consultation fee is charged before the consultation happens: the
 * patient opens a checkout for an appointment, pays through the provider's
 * hosted page, and the payment is confirmed by the provider's webhook (or by
 * the local test flow).
 *
 * The router is provider-agnostic: it asks the active provider what it
 * supports instead of comparing provider names.
 */
@Router({ alias: "payments" })
@Injectable()
export class PaymentsRouter {
  private readonly logger = new Logger(PaymentsRouter.name)

  constructor(private readonly payments: PaymentsService) {}

  /** Open a checkout for an appointment the patient booked. */
  @Mutation({ input: createCheckoutInput, meta: { roles: ["PATIENT"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  async createCheckout(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: CreateCheckoutInput,
  ) {
    return this.payments.createCheckout(ctx.user.id, input.appointmentId)
  }

  /** The patient's own payments, newest first. */
  @Query({ meta: { roles: ["PATIENT"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  async myPayments(@Ctx() ctx: AuthedTrpcContext) {
    return this.payments.findMyPayments(ctx.user.id)
  }

  /** A single payment (patient, the doctor of the appointment, or an admin). */
  @Query({ input: paymentIdInput })
  @UseMiddlewares(AuthMiddleware)
  async byId(@Ctx() ctx: AuthedTrpcContext, @Input() input: PaymentIdInput) {
    return this.payments.findOne(ctx.user.id, ctx.user.role ?? "", input.id)
  }

  /** Every payment — admin console. */
  @Query({ input: listPaymentsInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  async list(@Ctx() ctx: AuthedTrpcContext, @Input() input: ListPaymentsInput) {
    void ctx
    return this.payments.list(
      input.status,
      input.limit ?? 50,
      input.offset ?? 0,
    )
  }

  /** Refund a settled payment — admin console. */
  @Mutation({ input: refundPaymentInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  async refund(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: RefundPaymentInput,
  ) {
    return this.payments.refund(ctx.user.id, input.id, input.reason)
  }

  /**
   * Reconcile a payment with its provider — admin console.
   *
   * Gateways usually do not replay missed webhooks, so an operator can ask
   * the provider for the current state of a payment and apply it.
   */
  @Mutation({ input: paymentIdInput, meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  async reconcile(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: PaymentIdInput,
  ) {
    void ctx
    return this.payments.reconcile(input.id)
  }

  /**
   * The active payment provider.
   *
   * Public on purpose: the patient must know which gateway and payment
   * methods they will use before they start a checkout. Only the
   * capabilities are exposed — never a credential.
   */
  @Query()
  async activeProvider() {
    return this.payments.getActiveProvider()
  }

  /**
   * The payment providers this deployment can use (admin console).
   *
   * Exposes the capabilities of every known provider so the console can
   * explain what the active gateway supports (hosted checkout, refunds,
   * webhooks, test mode).
   */
  @Query({ meta: { roles: ["ADMIN"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  async providers() {
    return this.payments.listProviders()
  }

  /**
   * Confirm a payment in the local test flow.
   *
   * Only available while the active provider supports manual confirmation
   * (the local test provider) — a production deployment uses the provider's
   * webhook instead, so a payment can never be marked as paid from the
   * browser.
   */
  @Mutation({ input: confirmPaymentInput, meta: { roles: ["PATIENT"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  async confirm(
    @Ctx() ctx: AuthedTrpcContext,
    @Input() input: ConfirmPaymentInput,
  ) {
    if (!this.payments.activeCapabilities.manualConfirmation) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_NOT_CONFIGURED,
        message:
          "Payments are confirmed by the payment provider; this procedure is only available in the local test flow",
      })
    }
    this.logger.log(`Test payment confirmed for reference ${input.reference}`)
    return this.payments.confirmPayment(ctx.user.id, input.reference)
  }
}
