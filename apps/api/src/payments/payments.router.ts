import { BadRequestException, Inject, Injectable, Logger } from "@nestjs/common"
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
  CreateCheckoutInput,
  ListPaymentsInput,
  MockPayInput,
  PaymentIdInput,
  RefundPaymentInput,
} from "./payments.contracts"
import {
  createCheckoutInput,
  listPaymentsInput,
  mockPayInput,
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
 * the local mock flow).
 */
@Router({ alias: "payments" })
@Injectable()
export class PaymentsRouter {
  private readonly logger = new Logger(PaymentsRouter.name)

  constructor(
    private readonly payments: PaymentsService,
    @Inject("PAYMENT_PROVIDER_NAME") private readonly providerName: string,
  ) {}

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
   * Confirm a payment in the local mock flow.
   *
   * Only available while the mock provider is configured — a production
   * deployment uses the provider's webhook instead, so a payment can never be
   * marked as paid from the browser.
   */
  @Mutation({ input: mockPayInput, meta: { roles: ["PATIENT"] } })
  @UseMiddlewares(AuthMiddleware, RolesMiddleware)
  async mockPay(@Ctx() ctx: AuthedTrpcContext, @Input() input: MockPayInput) {
    if (this.providerName !== "mock") {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_NOT_CONFIGURED,
        message:
          "Payments are confirmed by the payment provider; this procedure is only available in the mock flow",
      })
    }
    this.logger.log(`Mock payment confirmed for reference ${input.reference}`)
    return this.payments.markPaid(ctx.user.id, input.reference)
  }
}
