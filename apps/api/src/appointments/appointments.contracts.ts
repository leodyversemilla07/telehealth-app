import { AppointmentStatus, VisitType } from "@telehealth/db"
import {
  consultationDataSharingConsentSchema,
  remoteConsultationConsentSchema,
} from "@workspace/shared"
import { z } from "zod"
import { isIsoDate, paginationInput } from "./../trpc/contracts.util"

export type { PaginationInput } from "../trpc/contracts.util"
export { paginationInput }

/**
 * Zod contracts for the appointments router — the single source of truth
 * for procedure inputs (the class-validator DTO mirror was removed).
 */

export const appointmentIdInput = z.object({
  id: z.string().min(1),
})

const isoDateTime = z.string().refine(isIsoDate, {
  message: "must be a valid ISO 8601 timestamp",
})

export const createAppointmentInput = z.object({
  doctorId: z.string().min(1),
  scheduleId: z.string().min(1),
  startTime: isoDateTime,
  endTime: isoDateTime,
  reason: z.string().max(2000).optional(),
  symptoms: z.string().max(5000).optional(),
  type: z.nativeEnum(VisitType).optional(),
  // Kept optional at the wire boundary so the service can return the stable
  // PRIVACY_CONSENT_REQUIRED domain error when consent is absent, denied, or
  // was accepted against an outdated patient-facing notice.
  consultationDataSharingConsent:
    consultationDataSharingConsentSchema.optional(),
  // Same reasoning for the remote-consultation acknowledgement: the service
  // returns REMOTE_CONSENT_REQUIRED rather than a generic validation error.
  remoteConsultationConsent: remoteConsultationConsentSchema.optional(),
})

export const updateAppointmentStatusInput = z.object({
  id: z.string().min(1),
  status: z.nativeEnum(AppointmentStatus),
})

export const rescheduleAppointmentInput = z.object({
  id: z.string().min(1),
  startTime: isoDateTime,
  endTime: isoDateTime,
})

export type CreateAppointmentInput = z.infer<typeof createAppointmentInput>
export type UpdateAppointmentStatusInput = z.infer<
  typeof updateAppointmentStatusInput
>
export type RescheduleAppointmentInput = z.infer<
  typeof rescheduleAppointmentInput
>
