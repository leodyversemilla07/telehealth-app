// Docs-standard package boundary: consumers import
// `import { prisma } from "@telehealth/db"` and get the shared Prisma 8 client
// plus enums / row types / contract artefacts — never the raw generated path.
import type { Scalars } from "@prisma/orm-postgres/components/runtime"
import type { Models } from "./prisma/contract.d.js"

export {
  SqlConnectionError,
  SqlQueryError,
} from "@prisma/orm-family-sql/errors"
export type { ResultType, Shape } from "@prisma/orm-postgres/components/runtime"
export type { JsonValue } from "@prisma/orm-postgres/contract-types"
export type { CreateInput } from "@prisma/orm-postgres/orm-client"
export {
  all,
  and,
  not,
  optionalFilters,
  or,
} from "@prisma/orm-postgres/orm-client"
export {
  BigNumber,
  isStructuredError,
  type PostgresTransactionContext,
} from "@prisma/orm-postgres/runtime"
export type { Contract, Models } from "./prisma/contract.d.js"
export type { Db } from "./prisma/db.js"
export { closeDb, contract, db, prisma } from "./prisma/db.js"

// Native Postgres enums are string unions in the Prisma 8 contract. Re-export
// const objects + matching union types to preserve the existing API shape.
export const Role = {
  PATIENT: "PATIENT",
  DOCTOR: "DOCTOR",
  ADMIN: "ADMIN",
} as const
export type Role = (typeof Role)[keyof typeof Role]

export const Language = {
  FILIPINO: "FILIPINO",
  ENGLISH: "ENGLISH",
} as const
export type Language = (typeof Language)[keyof typeof Language]

export const AppointmentStatus = {
  BOOKED: "BOOKED",
  CONFIRMED: "CONFIRMED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
} as const
export type AppointmentStatus =
  (typeof AppointmentStatus)[keyof typeof AppointmentStatus]

export const PaymentStatus = {
  PENDING: "PENDING",
  PAID: "PAID",
  FAILED: "FAILED",
  REFUNDED: "REFUNDED",
  CANCELLED: "CANCELLED",
} as const
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus]

export const VisitType = {
  VIDEO: "VIDEO",
  PHONE: "PHONE",
  IN_PERSON: "IN_PERSON",
} as const
export type VisitType = (typeof VisitType)[keyof typeof VisitType]

export const NotificationType = {
  APPOINTMENT_REMINDER: "APPOINTMENT_REMINDER",
  APPOINTMENT_CONFIRMATION: "APPOINTMENT_CONFIRMATION",
  APPOINTMENT_CANCELLED: "APPOINTMENT_CANCELLED",
  NEW_MESSAGE: "NEW_MESSAGE",
  SCHEDULE_UPDATED: "SCHEDULE_UPDATED",
  SYSTEM: "SYSTEM",
} as const
export type NotificationType =
  (typeof NotificationType)[keyof typeof NotificationType]

export const DocumentType = {
  LAB_RESULT: "LAB_RESULT",
  PRESCRIPTION: "PRESCRIPTION",
  IMAGING: "IMAGING",
  OTHER: "OTHER",
} as const
export type DocumentType = (typeof DocumentType)[keyof typeof DocumentType]

// Scalar row types (what a default ORM fetch returns).
export type Account = Scalars<Models.public_Account>
export type Appointment = Scalars<Models.public_Appointment>
export type AuditLog = Scalars<Models.public_AuditLog>
export type AvailabilitySchedule = Scalars<Models.public_AvailabilitySchedule>
export type ChatMessage = Scalars<Models.public_ChatMessage>
export type ConsentLog = Scalars<Models.public_ConsentLog>
export type Consultation = Scalars<Models.public_Consultation>
export type DoctorProfile = Scalars<Models.public_DoctorProfile>
export type MedicalDocument = Scalars<Models.public_MedicalDocument>
export type Notification = Scalars<Models.public_Notification>
export type NotificationPreference =
  Scalars<Models.public_NotificationPreference>
export type PatientProfile = Scalars<Models.public_PatientProfile>
export type Payment = Scalars<Models.public_Payment>
export type Prescription = Scalars<Models.public_Prescription>
export type PushSubscription = Scalars<Models.public_PushSubscription>
export type Review = Scalars<Models.public_Review>
export type SecurityAlert = Scalars<Models.public_SecurityAlert>
export type Session = Scalars<Models.public_Session>
export type TimeOff = Scalars<Models.public_TimeOff>
export type User = Scalars<Models.public_User>
export type Verification = Scalars<Models.public_Verification>
export type TwoFactor = Scalars<Models.public_twoFactor>
