-- Consultation payments.
--
-- One row per payment attempt for an appointment. The amount mirrors the
-- doctor's listed price at booking time (the client never sends an amount),
-- and `reference` is the identifier handed to the payment provider so an
-- incoming webhook can be matched back to the row without trusting the
-- provider payload alone.
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUNDED', 'CANCELLED');

CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PHP',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "provider" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "provider_reference" TEXT,
    "checkout_url" TEXT,
    "paid_at" TIMESTAMP(3),
    "refunded_at" TIMESTAMP(3),
    "failure_reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payments_reference_key" ON "payments"("reference");
CREATE UNIQUE INDEX "payments_provider_reference_key" ON "payments"("provider_reference");
CREATE INDEX "payments_appointmentId_idx" ON "payments"("appointmentId");
CREATE INDEX "payments_patientId_idx" ON "payments"("patientId");
CREATE INDEX "payments_status_idx" ON "payments"("status");
CREATE INDEX "payments_provider_idx" ON "payments"("provider");

ALTER TABLE "payments"
ADD CONSTRAINT "payments_appointmentId_fkey"
FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "payments"
ADD CONSTRAINT "payments_patientId_fkey"
FOREIGN KEY ("patientId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
