import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common"
import type { PaymentStatus, Prisma } from "@telehealth/db"
import { AuditLogsService } from "../audit-logs/audit-logs.service"
import { ERROR_CODES } from "../common/errors/error-codes"
import { PrismaService } from "../prisma/prisma.service"
import type { PaymentEvent, PaymentProvider } from "./payment-provider"

/** A payment as exposed to the API clients. */
export interface PaymentDto {
  id: string
  appointmentId: string
  amount: number
  currency: string
  status: PaymentStatus
  provider: string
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

const PAYMENT_INCLUDE = {
  appointment: {
    select: {
      startTime: true,
      doctor: { select: { user: { select: { name: true } } } },
    },
  },
  patient: { select: { name: true, email: true } },
} satisfies Prisma.PaymentInclude

type PaymentWithAppointment = Prisma.PaymentGetPayload<{
  include: typeof PAYMENT_INCLUDE
}>

/**
 * Consultation payments.
 *
 * The fee is always the doctor's listed `pricePerVisit`; the client never
 * sends an amount. A payment row is created in PENDING state, the provider
 * checkout is opened, and the row moves to PAID when the provider confirms
 * the payment (webhook) or when the patient confirms it in the local mock
 * flow.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    @Inject("PAYMENT_PROVIDER") private readonly provider: PaymentProvider,
    @Inject("PAYMENT_CURRENCY") private readonly currency: string,
    @Inject("PAYMENT_WEB_URL") private readonly webUrl: string,
  ) {}

  /** Serialize a payment row for the API. */
  toDto(payment: PaymentWithAppointment): PaymentDto {
    return {
      id: payment.id,
      appointmentId: payment.appointmentId,
      amount: Number(payment.amount),
      currency: payment.currency,
      status: payment.status,
      provider: payment.provider,
      reference: payment.reference,
      checkoutUrl: payment.checkoutUrl,
      paidAt: payment.paidAt?.toISOString() ?? null,
      refundedAt: payment.refundedAt?.toISOString() ?? null,
      failureReason: payment.failureReason,
      createdAt: payment.createdAt.toISOString(),
      patientId: payment.patientId,
      patientName: payment.patient.name,
      patientEmail: payment.patient.email,
      doctorName: payment.appointment.doctor.user.name,
      appointmentStartTime: payment.appointment.startTime.toISOString(),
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
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        patient: { select: { id: true, email: true, name: true } },
        doctor: {
          select: {
            pricePerVisit: true,
            user: { select: { name: true } },
          },
        },
      },
    })

    if (!appointment) throw new NotFoundException("Appointment not found")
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

    const paid = await this.prisma.payment.findFirst({
      where: { appointmentId, status: "PAID" },
    })
    if (paid) {
      throw new BadRequestException("This appointment is already paid")
    }

    const amount = Number(appointment.doctor.pricePerVisit)
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException(
        "This doctor has no consultation fee configured",
      )
    }

    const existing = await this.prisma.payment.findFirst({
      where: { appointmentId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    })

    const reference = existing?.reference ?? this.buildReference(appointmentId)
    const amountInMinorUnits = Math.round(amount * 100)

    const checkout = await this.provider.createCheckout({
      reference,
      amount: amountInMinorUnits,
      currency: this.currency,
      description: `Consultation with Dr. ${appointment.doctor.user.name ?? "doctor"}`,
      successUrl: `${this.webUrl}/patient/appointments/${appointmentId}?payment=success`,
      cancelUrl: `${this.webUrl}/patient/appointments/${appointmentId}?payment=cancelled`,
      customer: {
        email: appointment.patient.email,
        name: appointment.patient.name,
      },
      metadata: { appointmentId },
    })

    const payment = await this.prisma.payment.upsert({
      where: { reference },
      create: {
        appointmentId,
        patientId,
        amount,
        currency: this.currency,
        provider: this.provider.name,
        reference,
        providerReference: checkout.id,
        checkoutUrl: checkout.checkoutUrl,
      },
      update: {
        providerReference: checkout.id,
        checkoutUrl: checkout.checkoutUrl,
        failureReason: null,
      },
      include: PAYMENT_INCLUDE,
    })

    try {
      await this.auditLogs.createLog(
        patientId,
        "Opened payment checkout",
        appointmentId,
        `Provider: ${this.provider.name}; Amount: ${amount} ${this.currency}`,
      )
    } catch (err) {
      this.logger.error("Failed to create payment audit log:", err)
    }

    return this.toDto(payment)
  }

  /** The patient's own payments, newest first. */
  async findMyPayments(patientId: string) {
    const payments = await this.prisma.payment.findMany({
      where: { patientId },
      include: PAYMENT_INCLUDE,
      orderBy: { createdAt: "desc" },
    })
    return payments.map((payment) => this.toDto(payment))
  }

  /**
   * A single payment.
   *
   * The patient may see their own payments, the doctor of the appointment may
   * see the payments for their consultations, and admins may see all.
   */
  async findOne(actorId: string, role: string, paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        ...PAYMENT_INCLUDE,
        appointment: {
          select: {
            ...PAYMENT_INCLUDE.appointment.select,
            doctor: {
              select: {
                userId: true,
                user: { select: { name: true } },
              },
            },
          },
        },
      },
    })
    if (!payment) throw new NotFoundException("Payment not found")

    const isPatient = payment.patientId === actorId
    const isDoctor = payment.appointment.doctor.userId === actorId
    if (role !== "ADMIN" && !isPatient && !isDoctor) {
      throw new ForbiddenException("You cannot view this payment")
    }

    return this.toDto(payment)
  }

  /** All payments (admin console). */
  async list(status?: PaymentStatus, limit = 50, offset = 0) {
    const payments = await this.prisma.payment.findMany({
      where: status ? { status } : undefined,
      include: PAYMENT_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(limit, 1), 100),
      skip: Math.max(offset, 0),
    })
    return payments.map((payment) => this.toDto(payment))
  }

  /**
   * Mark a pending payment as paid.
   *
   * This is the local mock flow: the patient confirms the payment in the app.
   * It is only reachable while the mock provider is configured — the router
   * refuses the procedure otherwise, so a production deployment cannot be
   * tricked into marking payments as paid without the gateway.
   */
  async markPaid(patientId: string, reference: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { reference },
      include: PAYMENT_INCLUDE,
    })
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

    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: { status: "PAID", paidAt: new Date(), failureReason: null },
      include: PAYMENT_INCLUDE,
    })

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
   * states they are valid for.
   */
  async applyWebhookEvents(events: PaymentEvent[]) {
    const results: { reference: string; applied: boolean; status?: string }[] =
      []

    for (const event of events) {
      const payment = await this.prisma.payment.findUnique({
        where: { reference: event.reference },
      })
      if (!payment) {
        this.logger.warn(
          `Payment webhook for unknown reference ${event.reference} — ignored`,
        )
        results.push({ reference: event.reference, applied: false })
        continue
      }

      let status: PaymentStatus | null = null
      if (event.paid && payment.status === "PENDING") status = "PAID"
      else if (event.refunded && payment.status === "PAID") status = "REFUNDED"
      else if (event.failed && payment.status === "PENDING") status = "FAILED"

      if (!status) {
        results.push({
          reference: event.reference,
          applied: false,
          status: payment.status,
        })
        continue
      }

      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          status,
          paidAt: status === "PAID" ? new Date() : payment.paidAt,
          refundedAt: status === "REFUNDED" ? new Date() : payment.refundedAt,
          failureReason: status === "FAILED" ? event.type : null,
        },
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
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: PAYMENT_INCLUDE,
    })
    if (!payment) throw new NotFoundException("Payment not found")
    if (payment.status !== "PAID") {
      throw new BadRequestException("Only a settled payment can be refunded")
    }
    if (!payment.providerReference) {
      throw new BadRequestException("This payment has no provider reference")
    }

    const result = await this.provider.refund({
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

    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: { status: "REFUNDED", refundedAt: new Date() },
      include: PAYMENT_INCLUDE,
    })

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
   * Cancel the pending payments of an appointment.
   *
   * Called when the appointment is cancelled: an unfinished payment must not
   * stay payable.
   */
  async cancelPendingPayments(appointmentId: string) {
    const { count } = await this.prisma.payment.updateMany({
      where: { appointmentId, status: "PENDING" },
      data: { status: "CANCELLED" },
    })
    return count
  }

  /** The provider instance in use (exposed for the webhook route). */
  get paymentProvider(): PaymentProvider {
    return this.provider
  }

  private buildReference(appointmentId: string): string {
    return `pay_${appointmentId.replace(/-/g, "").slice(0, 24)}_${Date.now().toString(36)}`
  }
}
