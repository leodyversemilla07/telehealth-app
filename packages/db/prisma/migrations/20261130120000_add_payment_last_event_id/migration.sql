-- Track the last provider event applied to a payment.
-- Gateway webhook deliveries are at-least-once, so a repeated event id must
-- not be applied twice.
ALTER TABLE "payments" ADD COLUMN "last_event_id" TEXT;
