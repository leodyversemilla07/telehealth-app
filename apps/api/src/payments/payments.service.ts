import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common"
import type { Payment, PaymentStatus } from "@telehealth/db"
import { BigNumber } from "@telehealth/db"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { ERROR_CODES } from "../common/errors/error-codes"
import { PrismaService } from "../prisma/prisma.service"
import type {
  PaymentEvent,
  PaymentEventType,
  PaymentState,
} from "./payment-provider"
import { capabilitiesForProvider, labelForProvider } from "./payment-providers"
import { PaymentProvidersService } from "./payment-providers.service"

/** A payment as exposed to the API clients. */
export interface PaymentDto {
  id: string
  appointmentId: string
  amount: number
  currency: string
  status: PaymentStatus
  /** The provider that handles this payment ("mock", "paymongo", "stripe"). */
  provider: string
  /** "live" — real money moves; "test" — no real money is charged. */
  providerMode: "live" | "test"
  /** Human-readable provider name. */
  providerLabel: string
  reference: string
  checkoutUrl: string | null
  paidAt: string | null
  refundedAt: string | null
  failureReason: string | null
  createdAt: string
  /** The patient who paid. */
  patientId: string
  patientName: string | null
  patientEmail: string | null
  /** Doctor name — shown in the patient's payment history. */
  doctorName: string | null
  /** Appointment start time (ISO 8601, UTC). */
  appointmentStartTime: string | null
}

type PaymentWithAppointment = Payment & {
  appointment: {
    startTime: Date
    doctor: {
      userId: string
      user: { name: string | null } | null
    } | null
  } | null
  patient: { name: string | null; email: string } | null
}

/**
 * Consultation payments.
 *
 * The fee is always the doctor's listed `pricePerVisit`; the client never
 * sends an amount. A payment row is created in PENDING state, the provider
 * checkout is opened, and the row moves to PAID when the provider confirms
 * the payment (webhook) or when the patient confirms it in the local test
 * flow.
 *
 * The service is provider-agnostic: it works against the canonical
 * {@link PaymentProvider} contract, so it never mentions a concrete gateway.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly providers: PaymentProvidersService,
    @Inject("PAYMENT_WEB_URL") private readonly webUrl: string,
  ) {}

  private paymentQuery() {
    return this.prisma.orm.public.Payment.include(
      "appointment",
      (appointment) =>
        appointment
          .select("startTime")
          .include("doctor", (doctor) =>
            doctor
              .select("userId")
              .include("user", (user) => user.select("name")),
          ),
    ).include("patient", (patient) => patient.select("name", "email"))
  }

  /** Serialize a payment row for the API. */
  toDto(payment: PaymentWithAppointment): PaymentDto {
    const capabilities = capabilitiesForProvider(payment.provider)
    return {
      id: payment.id,
      appointmentId: payment.appointmentId,
      amount: Number(payment.amount),
      currency: payment.currency,
      status: payment.status,
      provider: payment.provider,
      providerMode: capabilities?.testMode ? "test" : "live",
      providerLabel: labelForProvider(payment.provider),
      reference: payment.reference,
      checkoutUrl: payment.checkoutUrl,
      paidAt: payment.paidAt?.toISOString() ?? null,
      refundedAt: payment.refundedAt?.toISOString() ?? null,
      failureReason: payment.failureReason,
      createdAt: payment.createdAt.toISOString(),
      patientId: payment.patientId,
      patientName: payment.patient?.name ?? null,
      patientEmail: payment.patient?.email ?? null,
      doctorName: payment.appointment?.doctor?.user?.name ?? null,
      appointmentStartTime:
        payment.appointment?.startTime.toISOString() ?? null,
    }
  }

  /**
   * Open a checkout for an appointment.
   *
   * Reuses the pending payment of the appointment so a patient who closes the
   * checkout page does not accumulate rows; a new provider session is opened
   * because the old one may have expired.
   */
  async createCheckout(patientId: string, appointmentId: string) {
    const appointment = await this.prisma.orm.public.Appointment.where({
      id: appointmentId,
    })
      .include("patient", (patient) => patient.select("id", "email", "name"))
      .include("doctor", (doctor) =>
        doctor
          .select("pricePerVisit")
          .include("user", (user) => user.select("name")),
      )
      .first()

    if (!appointment) throw new NotFoundException("Appointment not found")
    if (!appointment.doctor || !appointment.patient) {
      throw new NotFoundException("Appointment not found")
    }
    if (appointment.patientId !== patientId) {
      throw new ForbiddenException(
        "This appointment belongs to another patient",
      )
    }
    if (
      appointment.status === "CANCELLED" ||
      appointment.status === "COMPLETED"
    ) {
      throw new BadRequestException(
        "This appointment can no longer be paid for",
      )
    }

    const paid = await this.prisma.orm.public.Payment.where({
      appointmentId,
      status: "PAID",
    }).first()
    if (paid) {
      throw new BadRequestException("This appointment is already paid")
    }

    const amount = Number(appointment.doctor.pricePerVisit)
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException(
        "This doctor has no consultation fee configured",
      )
    }

    const existing = await this.prisma.orm.public.Payment.where({
      appointmentId,
      status: "PENDING",
    })
      .orderBy((payment) => payment.createdAt.desc())
      .first()

    const reference = existing?.reference ?? this.buildReference(appointmentId)
    const amountInMinorUnits = Math.round(amount * 100)
    const provider = this.providers.active

    const checkout = await provider.createCheckout({
      reference,
      amount: amountInMinorUnits,
      currency: this.providers.paymentCurrency,
      description: `Consultation with Dr. ${appointment.doctor.user?.name ?? "doctor"}`,
      successUrl: `${this.webUrl}/patient/appointments/${appointmentId}?payment=success`,
      cancelUrl: `${this.webUrl}/patient/appointments/${appointmentId}?payment=cancelled`,
      customer: {
        email: appointment.patient.email,
        name: appointment.patient.name,
      },
      metadata: { appointmentId },
    })

    const payment = await this.paymentQuery().upsert({
      create: {
        appointmentId,
        patientId,
        amount: new BigNumber(amount),
        currency: this.providers.paymentCurrency,
        provider: provider.name,
        reference,
        providerReference: checkout.id,
        checkoutUrl: checkout.checkoutUrl,
      },
      update: {
        providerReference: checkout.id,
        checkoutUrl: checkout.checkoutUrl,
        failureReason: null,
      },
      conflictOn: ["reference"],
    })

    try {
      await this.auditLogs.createLog(
        patientId,
        "Opened payment checkout",
        appointmentId,
        `Provider: ${provider.name}; Amount: ${amount} ${this.providers.paymentCurrency}`,
      )
    } catch (err) {
      this.logger.error("Failed to create payment audit log:", err)
    }

    return this.toDto(payment)
  }

  /** The patient's own payments, newest first. */
  async findMyPayments(patientId: string) {
    const payments = await this.paymentQuery()
      .where({ patientId })
      .orderBy((payment) => payment.createdAt.desc())
      .all()
    return payments.map((payment) => this.toDto(payment))
  }

  /**
   * A single payment.
   *
   * The patient may see their own payments, the doctor of the appointment may
   * see the payments for their consultations, and admins may see all.
   */
  async findOne(actorId: string, role: string, paymentId: string) {
    const payment = await this.paymentQuery().where({ id: paymentId }).first()
    if (!payment) throw new NotFoundException("Payment not found")

    const isPatient = payment.patientId === actorId
    const isDoctor = payment.appointment?.doctor?.userId === actorId
    if (role !== "ADMIN" && !isPatient && !isDoctor) {
      throw new ForbiddenException("You cannot view this payment")
    }

    return this.toDto(payment)
  }

  /** All payments (admin console). */
  async list(status?: PaymentStatus, limit = 50, offset = 0) {
    let query = this.paymentQuery()
    if (status) query = query.where({ status })
    const payments = await query
      .orderBy((payment) => payment.createdAt.desc())
      .limit(Math.min(Math.max(limit, 1), 100))
      .offset(Math.max(offset, 0))
      .all()
    return payments.map((payment) => this.toDto(payment))
  }

  /**
   * Confirm a payment in the local test flow.
   *
   * The patient confirms the payment in the app. It is only reachable while
   * the active provider supports manual confirmation (the local test
   * provider) — the router refuses the procedure for real gateways, so a
   * production deployment cannot be tricked into marking payments as paid
   * without the gateway.
   */
  async confirmPayment(patientId: string, reference: string) {
    const payment = await this.paymentQuery().where({ reference }).first()
    if (!payment) throw new NotFoundException("Payment not found")
    if (payment.patientId !== patientId) {
      throw new ForbiddenException("This payment belongs to another patient")
    }
    if (payment.status === "PAID") {
      // Idempotent: the patient may reload the checkout page.
      return this.toDto(payment)
    }
    if (payment.status !== "PENDING") {
      throw new BadRequestException(
        `This payment is ${payment.status.toLowerCase()} and cannot be completed`,
      )
    }

    const updated = await this.paymentQuery()
      .where({ id: payment.id })
      .updateFirst({
        status: "PAID",
        paidAt: new Date(),
        failureReason: null,
      })
    if (!updated) throw new NotFoundException("Payment not found")

    try {
      await this.auditLogs.createLog(
        patientId,
        "Paid consultation fee",
        payment.appointmentId,
        `Amount: ${payment.amount} ${payment.currency}; Provider: ${payment.provider}`,
      )
    } catch (err) {
      this.logger.error("Failed to create payment audit log:", err)
    }

    return this.toDto(updated)
  }

  /**
   * Apply provider webhook events.
   *
   * Webhooks are delivered at least once, so applying the same event twice
   * must not change the outcome: transitions are only applied from the
   * states they are valid for, and an event id that was already applied is
   * skipped.
   */
  async applyWebhookEvents(events: PaymentEvent[]) {
    const results: { reference: string; applied: boolean; status?: string }[] =
      []

    for (const event of events) {
      const payment = await this.prisma.orm.public.Payment.where({
        reference: event.reference,
      }).first()
      if (!payment) {
        this.logger.warn(
          `Payment webhook for unknown reference ${event.reference} — ignored`,
        )
        results.push({ reference: event.reference, applied: false })
        continue
      }

      if (payment.lastEventId && payment.lastEventId === event.id) {
        // The gateway delivered the same event twice — nothing to do.
        results.push({
          reference: event.reference,
          applied: false,
          status: payment.status,
        })
        continue
      }

      const status = this.nextStatus(payment.status, event.type)
      if (!status) {
        results.push({
          reference: event.reference,
          applied: false,
          status: payment.status,
        })
        continue
      }

      await this.prisma.orm.public.Payment.where({
        id: payment.id,
      }).updateFirst({
        status,
        paidAt: status === "PAID" ? new Date() : payment.paidAt,
        refundedAt: status === "REFUNDED" ? new Date() : payment.refundedAt,
        failureReason: status === "FAILED" ? event.type : null,
        lastEventId: event.id,
      })

      try {
        await this.auditLogs.createLog(
          payment.patientId,
          status === "PAID"
            ? "Paid consultation fee"
            : status === "REFUNDED"
              ? "Refunded consultation fee"
              : "Payment failed",
          payment.appointmentId,
          `Provider: ${payment.provider}; Event: ${event.type}`,
        )
      } catch (err) {
        this.logger.error("Failed to create payment audit log:", err)
      }

      results.push({
        reference: event.reference,
        applied: true,
        status,
      })
    }

    return results
  }

  /**
   * The status a provider event moves a payment to.
   *
   * Only the transitions that make sense are allowed: a payment can be paid
   * once and refunded once, and a late "failed" event can never undo a
   * settled payment.
   */
  private nextStatus(
    current: PaymentStatus,
    event: PaymentEventType,
  ): PaymentStatus | null {
    if (event === "paid" && current === "PENDING") return "PAID"
    if (event === "refunded" && current === "PAID") return "REFUNDED"
    if ((event === "failed" || event === "expired") && current === "PENDING") {
      return "FAILED"
    }
    return null
  }

  /**
   * Refund a settled payment.
   *
   * The provider performs the refund; the row is only marked REFUNDED when
   * the provider accepted the request.
   */
  async refund(
    actorId: string,
    paymentId: string,
    reason: string,
  ): Promise<PaymentDto> {
    const payment = await this.paymentQuery().where({ id: paymentId }).first()
    if (!payment) throw new NotFoundException("Payment not found")
    if (payment.status !== "PAID") {
      throw new BadRequestException("Only a settled payment can be refunded")
    }
    if (!payment.providerReference) {
      throw new BadRequestException("This payment has no provider reference")
    }

    // Refund through the provider that handled the payment — not through
    // whichever provider happens to be active now.
    const provider = this.providers.resolve(payment.provider)
    if (!provider.capabilities.refunds) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_REFUND_UNSUPPORTED,
        message: `The ${provider.name} provider does not support refunds`,
      })
    }

    const result = await provider.refund({
      providerReference: payment.providerReference,
      amount: Math.round(Number(payment.amount) * 100),
      reason,
    })

    if (!result.accepted) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_REFUND_REJECTED,
        message: result.message ?? "The payment provider rejected the refund",
      })
    }

    const updated = await this.paymentQuery()
      .where({ id: payment.id })
      .updateFirst({ status: "REFUNDED", refundedAt: new Date() })
    if (!updated) throw new NotFoundException("Payment not found")

    try {
      await this.auditLogs.createLog(
        actorId,
        "Refunded consultation fee",
        payment.appointmentId,
        `Reason: ${reason}; Provider: ${payment.provider}`,
      )
    } catch (err) {
      this.logger.error("Failed to create payment audit log:", err)
    }

    return this.toDto(updated)
  }

  /**
   * Reconcile a payment with the provider.
   *
   * Gateways usually do not replay missed webhooks, so an operator can ask
   * the provider for the current state of a payment and apply it.
   */
  async reconcile(paymentId: string) {
    const payment = await this.paymentQuery().where({ id: paymentId }).first()
    if (!payment) throw new NotFoundException("Payment not found")
    if (!payment.providerReference) {
      throw new BadRequestException("This payment has no provider reference")
    }

    const provider = this.providers.resolve(payment.provider)
    const details = await provider.fetchPayment(payment.providerReference)
    if (!details) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_PROVIDER_UNAVAILABLE,
        message: `The ${provider.name} provider could not be reached`,
      })
    }

    const state: PaymentState = details.state
    const status = this.nextStatus(payment.status, stateToEventType(state))
    if (!status) {
      return { reconciled: false, payment: this.toDto(payment) }
    }

    const updated = await this.paymentQuery()
      .where({ id: payment.id })
      .updateFirst({
        status,
        paidAt: status === "PAID" ? new Date() : payment.paidAt,
        refundedAt: status === "REFUNDED" ? new Date() : payment.refundedAt,
      })
    if (!updated) throw new NotFoundException("Payment not found")

    try {
      await this.auditLogs.createLog(
        payment.patientId,
        status === "PAID"
          ? "Paid consultation fee"
          : status === "REFUNDED"
            ? "Refunded consultation fee"
            : "Payment failed",
        payment.appointmentId,
        `Provider: ${payment.provider}; Reconciled from the provider`,
      )
    } catch (err) {
      this.logger.error("Failed to create payment audit log:", err)
    }

    return { reconciled: true, payment: this.toDto(updated) }
  }

  /**
   * Cancel the pending payments of an appointment.
   *
   * Called when the appointment is cancelled: an unfinished payment must not
   * stay payable.
   */
  async cancelPendingPayments(appointmentId: string) {
    const count = await this.prisma.orm.public.Payment.where({
      appointmentId,
      status: "PENDING",
    }).updateAndCount({ status: "CANCELLED" })
    return count
  }

  /** The providers available to this deployment (admin console). */
  listProviders() {
    return this.providers.describe()
  }

  /**
   * The active provider, without any credentials.
   *
   * Public on purpose: the patient must know which gateway and payment
   * methods they will use before they start a checkout.
   */
  getActiveProvider() {
    const provider = this.providers.active
    return {
      id: provider.name,
      label: this.providers
        .describe()
        .find((entry) => entry.id === provider.name)?.label,
      testMode: provider.capabilities.testMode,
      manualConfirmation: provider.capabilities.manualConfirmation,
      supportedMethods: provider.capabilities.supportedMethods,
      supportedCurrencies: provider.capabilities.supportedCurrencies,
    }
  }

  /** The capabilities of the active provider. */
  get activeCapabilities() {
    return this.providers.active.capabilities
  }

  private buildReference(appointmentId: string): string {
    return `pay_${appointmentId.replace(/-/g, "").slice(0, 24)}_${Date.now().toString(36)}`
  }
}

/** Translate a canonical provider state into an event type. */
function stateToEventType(state: PaymentState): PaymentEventType {
  switch (state) {
    case "paid":
      return "paid"
    case "refunded":
      return "refunded"
    case "failed":
    case "cancelled":
      return "failed"
    default:
      return "pending"
  }
}
