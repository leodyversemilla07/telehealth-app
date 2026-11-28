-- Store the explicit patient consent accepted for each consultation.
--
-- Account-wide consent preferences keep appointmentId/policyVersion NULL.
-- The consultation_data_sharing type is written only together with an
-- appointment and the exact patient-facing notice version that was accepted.
ALTER TABLE "consent_logs"
ADD COLUMN "appointmentId" TEXT,
ADD COLUMN "policyVersion" TEXT;

CREATE INDEX "consent_logs_consentType_idx" ON "consent_logs" ("consentType");
CREATE INDEX "consent_logs_appointmentId_idx" ON "consent_logs" ("appointmentId");

ALTER TABLE "consent_logs"
ADD CONSTRAINT "consent_logs_appointmentId_fkey"
FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
