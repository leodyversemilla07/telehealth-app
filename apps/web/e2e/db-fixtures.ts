import { randomUUID } from "node:crypto"
import { BigNumber, db, type JsonValue } from "@telehealth/db"
import { loadRootEnv } from "@telehealth/env"
import { hashPassword, symmetricEncrypt } from "better-auth/crypto"

const DEFAULT_FIXTURE_TWO_FACTOR_SECRET = "JBSWY3DPEHPK3PXP"

loadRootEnv()

/**
 * Direct database fixtures for admin-management E2E tests.
 *
 * The seed only provides one approved doctor and no pending doctor, fixture
 * patient, audit events, or payment refund target. Creating unique rows per
 * run (and removing them in afterAll) keeps the specs repeatable against an
 * accumulated local database without ever mutating the seeded accounts or
 * `seed-appointment-1`.
 */

export type FixtureRole = "PATIENT" | "DOCTOR" | "ADMIN"

export interface FixtureUser {
  id: string
  email: string
  name: string
  role: FixtureRole
}

export interface FixtureDoctor {
  user: FixtureUser
  profile: {
    id: string
    userId: string
    prcLicenseNumber: string
  }
}

export interface FixtureAuditLogInput {
  action: string
  actorId: string
  actorEmail: string
  targetId?: string | null
  targetEmail?: string | null
  reason?: string | null
  timestamp?: Date
}

export interface FixtureAuditLog {
  id: string
  action: string
  actorId: string
  actorEmail: string
  targetId: string | null
  targetEmail: string | null
  reason: string | null
  timestamp: Date
}

export type NotificationPreferenceValues = {
  appointmentReminder: boolean
  appointmentConfirmation: boolean
  appointmentCancelled: boolean
  newMessage: boolean
  scheduleUpdated: boolean
  system: boolean
  pushEnabled: boolean
}

export interface SecurityAlertSnapshot {
  id: string
  read: boolean
}

export function uniqueToken(prefix = "e2e"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`
}

export function phtToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
  }).format(new Date())
}

export function phtAddDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** A UTC instant at `time` on the given PHT calendar day. */
export function phtInstant(date: string, time = "12:00:00"): Date {
  return new Date(`${date}T${time}+08:00`)
}

export async function createFixtureUser(input: {
  email: string
  name: string
  role?: FixtureRole
  password?: string
}): Promise<FixtureUser> {
  const role = input.role ?? "PATIENT"
  const user = await db.orm.public.User.create({
    email: input.email,
    name: input.name,
    emailVerified: true,
    role,
  })
  const password = await hashPassword(input.password ?? "Fixture123!")
  await db.orm.public.Account.create({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password,
  })
  return {
    id: user.id,
    email: user.email,
    name: user.name ?? input.name,
    role,
  }
}

export async function createFixturePatient(input: {
  email: string
  name: string
  password?: string
  dob?: Date
  sex?: string
  phone?: string
  address?: string
  philhealthNumber?: string
  weight?: number
  height?: number
  medicalHistory?: Record<string, unknown>
}): Promise<FixtureUser> {
  const user = await createFixtureUser({
    email: input.email,
    name: input.name,
    role: "PATIENT",
    password: input.password,
  })
  await db.orm.public.PatientProfile.create({
    userId: user.id,
    dob: input.dob,
    sex: input.sex,
    phone: input.phone,
    address: input.address,
    philhealthNumber: input.philhealthNumber,
    weight: input.weight ?? 60,
    height: input.height ?? 165,
    medicalHistory: (input.medicalHistory ?? {}) as JsonValue,
  })
  return user
}

export async function createFixtureDoctor(input: {
  token: string
  email: string
  name: string
  specialty?: string
  pricePerVisit?: number
  twoFactorSecret?: string
}): Promise<FixtureDoctor> {
  const user = await createFixtureUser({
    email: input.email,
    name: input.name,
    role: "DOCTOR",
  })
  if (input.twoFactorSecret) {
    await createFixtureTwoFactor(user.id, { secret: input.twoFactorSecret })
  }
  const prcLicenseNumber = `PRC-E2E-${input.token.toUpperCase()}`.slice(0, 80)
  const profile = await db.orm.public.DoctorProfile.create({
    userId: user.id,
    specialty: input.specialty ?? "E2E General Practice",
    prcLicenseNumber,
    prcLicenseExpiry: new Date("2030-12-31T00:00:00.000Z"),
    philhealthAccreditation: `PH-E2E-${input.token}`.slice(0, 80),
    bio: `E2E fixture doctor ${input.token}`,
    clinicAddress: "E2E Clinic",
    pricePerVisit: new BigNumber(input.pricePerVisit ?? 500),
    isApproved: false,
    isVerified: false,
  })
  return {
    user,
    profile: {
      id: profile.id,
      userId: profile.userId,
      prcLicenseNumber: profile.prcLicenseNumber,
    },
  }
}

export async function getUserById(id: string) {
  return db.orm.public.User.where({ id }).first()
}

export async function getUserByEmail(email: string) {
  return db.orm.public.User.where({ email }).first()
}

export async function getDoctorProfileById(id: string) {
  return db.orm.public.DoctorProfile.where({ id }).first()
}

export async function getPatientProfileByUserId(userId: string) {
  return db.orm.public.PatientProfile.where({ userId }).first()
}

export async function createFixtureTwoFactor(
  userId: string,
  input: {
    secret?: string
    backupCodes?: string[]
    enabled?: boolean
    verified?: boolean
  } = {},
) {
  const authSecret = process.env.BETTER_AUTH_SECRET
  if (!authSecret) {
    throw new Error(
      "BETTER_AUTH_SECRET is required to seed 2FA-enabled accounts",
    )
  }
  const enabled = input.enabled ?? true
  const backupCodes = JSON.stringify(
    input.backupCodes ?? ["ABCD-EFGH", "IJKL-MNOP", "QRST-UVWX"],
  )
  const encryptedSecret = await symmetricEncrypt({
    key: authSecret,
    data: input.secret ?? DEFAULT_FIXTURE_TWO_FACTOR_SECRET,
  })
  const encryptedBackupCodes = await symmetricEncrypt({
    key: authSecret,
    data: backupCodes,
  })
  await db.orm.public.User.where({ id: userId }).updateFirst({
    twoFactorEnabled: enabled,
  })
  return db.orm.public.twoFactor.upsert({
    create: {
      id: randomUUID(),
      userId,
      secret: encryptedSecret,
      backupCodes: encryptedBackupCodes,
      verified: input.verified ?? true,
    },
    update: {
      secret: encryptedSecret,
      backupCodes: encryptedBackupCodes,
      verified: input.verified ?? true,
    },
    conflictOn: ["userId"],
  })
}

export async function getTwoFactorByUserId(userId: string) {
  return db.orm.public.twoFactor.where({ userId }).first()
}

export async function createFixtureVerification(input: {
  userId: string
  token?: string
  identifier?: string
  value?: string
  expiresAt?: Date
}) {
  const identifier =
    input.identifier ??
    (input.token ? `reset-password:${input.token}` : undefined)
  if (!identifier) {
    throw new Error("createFixtureVerification requires a token or identifier")
  }
  return db.orm.public.Verification.create({
    identifier,
    value: input.value ?? input.userId,
    expiresAt: input.expiresAt ?? new Date(Date.now() + 60 * 60 * 1000),
  })
}

export async function getVerificationByToken(token: string) {
  return db.orm.public.Verification.where({
    identifier: `reset-password:${token}`,
  }).first()
}

export async function getVerificationById(id: string) {
  return db.orm.public.Verification.where({ id }).first()
}

export async function getAccountsByUserId(userId: string) {
  return db.orm.public.Account.where({ userId }).all()
}

export async function getVerificationsByIdentifier(identifier: string) {
  return db.orm.public.Verification.where({ identifier }).all()
}

export async function deleteVerificationIds(ids: string[]): Promise<void> {
  for (const id of ids) {
    await db.orm.public.Verification.where({ id }).deleteAll()
  }
}

export async function getSessionsByUserId(userId: string) {
  return db.orm.public.Session.where({ userId })
    .orderBy((session) => session.createdAt.desc())
    .all()
}

export async function getSessionById(id: string) {
  return db.orm.public.Session.where({ id }).first()
}

export async function getReviewById(id: string) {
  return db.orm.public.Review.where({ id }).first()
}

export async function getChatMessageById(id: string) {
  return db.orm.public.ChatMessage.where({ id }).first()
}

export async function getMedicalDocumentById(id: string) {
  return db.orm.public.MedicalDocument.where({ id }).first()
}

export async function getConsentLogById(id: string) {
  return db.orm.public.ConsentLog.where({ id }).first()
}

export async function getNotificationById(id: string) {
  return db.orm.public.Notification.where({ id }).first()
}

export async function getPushSubscriptionById(id: string) {
  return db.orm.public.PushSubscription.where({ id }).first()
}

export async function getSecurityAlertById(id: string) {
  return db.orm.public.SecurityAlert.where({ id }).first()
}

export async function getNotificationPreferenceByUserId(userId: string) {
  return db.orm.public.NotificationPreference.where({ userId }).first()
}

export async function findSessionByToken(token: string) {
  return db.orm.public.Session.where({ token }).first()
}

export async function getDoctorProfileByUserId(userId: string) {
  return db.orm.public.DoctorProfile.where({ userId }).first()
}

export async function deleteFixtureUsers(ids: string[]): Promise<void> {
  for (const id of ids) {
    await db.orm.public.User.where({ id }).deleteAll()
  }
}

export async function createFixtureAuditLog(
  input: FixtureAuditLogInput,
): Promise<FixtureAuditLog> {
  const created = await db.orm.public.AuditLog.create({
    action: input.action,
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    targetId: input.targetId ?? null,
    targetEmail: input.targetEmail ?? null,
    reason: input.reason ?? null,
  })
  const timestamp = input.timestamp ?? created.timestamp ?? new Date()
  await db.orm.public.AuditLog.where({ id: created.id }).updateFirst({
    timestamp,
  })
  return {
    id: created.id,
    action: input.action,
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    targetId: input.targetId ?? null,
    targetEmail: input.targetEmail ?? null,
    reason: input.reason ?? null,
    timestamp,
  }
}

export async function deleteAuditLogsByIds(ids: string[]): Promise<void> {
  for (const id of ids) {
    await db.orm.public.AuditLog.where({ id }).deleteAll()
  }
}

export async function deleteAuditLogsForTargets(
  targetIds: string[],
): Promise<void> {
  for (const targetId of targetIds) {
    await db.orm.public.AuditLog.where({ targetId }).deleteAll()
  }
}

export async function getAuditLogsForTarget(targetId: string) {
  return db.orm.public.AuditLog.where({ targetId })
    .orderBy((log) => log.timestamp.desc())
    .all()
}

export async function getAuditLogsByIds(ids: string[]) {
  const logs = []
  for (const id of ids) {
    const log = await db.orm.public.AuditLog.where({ id }).first()
    if (log) logs.push(log)
  }
  return logs
}

export async function createFixtureSecurityAlert(input: {
  userId: string
  title: string
  message: string
}): Promise<{ id: string; title: string; read: boolean }> {
  const alert = await db.orm.public.SecurityAlert.create({
    userId: input.userId,
    title: input.title,
    message: input.message,
  })
  return { id: alert.id, title: alert.title, read: alert.read }
}

export async function snapshotSecurityAlerts(
  userId: string,
): Promise<SecurityAlertSnapshot[]> {
  const rows = await db.orm.public.SecurityAlert.where({ userId })
    .select("id", "read")
    .all()
  return rows.map((row) => ({ id: row.id, read: row.read }))
}

export async function restoreSecurityAlerts(
  snapshot: SecurityAlertSnapshot[],
  fixtureAlertIds: string[],
): Promise<void> {
  for (const id of fixtureAlertIds) {
    await db.orm.public.SecurityAlert.where({ id }).deleteAll()
  }
  for (const alert of snapshot) {
    await db.orm.public.SecurityAlert.where({ id: alert.id }).updateFirst({
      read: alert.read,
    })
  }
}

export async function snapshotNotificationPreferences(
  userId: string,
): Promise<NotificationPreferenceValues | null> {
  const row = await db.orm.public.NotificationPreference.where({
    userId,
  }).first()
  if (!row) return null
  return {
    appointmentReminder: row.appointmentReminder,
    appointmentConfirmation: row.appointmentConfirmation,
    appointmentCancelled: row.appointmentCancelled,
    newMessage: row.newMessage,
    scheduleUpdated: row.scheduleUpdated,
    system: row.system,
    pushEnabled: row.pushEnabled,
  }
}

export async function restoreNotificationPreferences(
  userId: string,
  snapshot: NotificationPreferenceValues | null,
): Promise<void> {
  if (!snapshot) {
    // getPreferences returns defaults without persisting a row, so an absent
    // row must stay absent after cleanup.
    await db.orm.public.NotificationPreference.where({ userId }).deleteAll()
    return
  }
  await db.orm.public.NotificationPreference.upsert({
    create: { userId, ...snapshot },
    update: snapshot,
    conflictOn: ["userId"],
  })
}

export async function getPaymentByAppointmentId(appointmentId: string) {
  return db.orm.public.Payment.where({ appointmentId })
    .orderBy((payment) => payment.createdAt.desc())
    .first()
}

async function collectAuditLogIds(input: {
  userId?: string
  emails?: string[]
}): Promise<string[]> {
  const ids = new Set<string>()
  if (input.userId) {
    for (const row of await db.orm.public.AuditLog.where({
      actorId: input.userId,
    }).all()) {
      ids.add(row.id)
    }
    for (const row of await db.orm.public.AuditLog.where({
      targetId: input.userId,
    }).all()) {
      ids.add(row.id)
    }
  }
  for (const email of input.emails ?? []) {
    for (const row of await db.orm.public.AuditLog.where({
      actorEmail: email,
    }).all()) {
      ids.add(row.id)
    }
    for (const row of await db.orm.public.AuditLog.where({
      targetEmail: email,
    }).all()) {
      ids.add(row.id)
    }
  }
  return [...ids]
}

export async function getSecurityAlertsByUserId(userId: string) {
  return db.orm.public.SecurityAlert.where({ userId })
    .orderBy((alert) => alert.createdAt.desc())
    .all()
}

export async function expireFixtureSession(
  sessionId: string,
  expiresAt = new Date(Date.now() - 60_000),
) {
  await db.orm.public.Session.where({ id: sessionId }).updateFirst({
    expiresAt,
  })
}

export async function getAuditLogsForUser(
  userId: string,
  emails: string[] = [],
) {
  const ids = await collectAuditLogIds({ userId, emails })
  const logs = []
  for (const id of ids) {
    const log = await db.orm.public.AuditLog.where({ id }).first()
    if (log) logs.push(log)
  }
  return logs.sort(
    (a, b) => (b.timestamp?.getTime() ?? 0) - (a.timestamp?.getTime() ?? 0),
  )
}

export async function deleteAuditLogsForUser(
  userId: string,
  emails: string[] = [],
): Promise<void> {
  const ids = await collectAuditLogIds({ userId, emails })
  await deleteAuditLogsByIds(ids)
}

export async function deleteAuditLogsForEmails(
  emails: string[],
): Promise<void> {
  const ids = await collectAuditLogIds({ emails })
  await deleteAuditLogsByIds(ids)
}

export interface AccountDeletionFixtures {
  counterpart: FixtureUser
  doctor: FixtureDoctor
  appointmentId: string
  documentId: string
  reviewId: string
  consentLogId: string
  notificationId: string
  pushSubscriptionId: string
  securityAlertId: string
  twoFactorId: string
  auditOwnId: string
  auditTargetId: string
  auditOwnReason: string
  auditTargetReason: string
  chatFromPatientId: string
  chatToPatientId: string
  verificationEmailId: string
  verificationUserId: string
}

/**
 * Create representative patient/counterpart rows used by the account deletion
 * spec. The caller owns cleanup of both fixture users and the returned ids.
 */
export async function createAccountDeletionFixtures(input: {
  token: string
  patient: FixtureUser
}): Promise<AccountDeletionFixtures> {
  const { token, patient } = input
  const counterpart = await createFixtureUser({
    email: `counterpart-${token}@example.com`,
    name: `E2E Counterpart ${token}`,
    role: "PATIENT",
  })
  const doctor = await createFixtureDoctor({
    token: `${token}-doc`,
    email: `doctor-${token}@example.com`,
    name: `E2E Doctor ${token}`,
  })
  const schedule = await db.orm.public.AvailabilitySchedule.create({
    doctorId: doctor.profile.id,
    monday: JSON.stringify(["09:00-17:00"]),
    slotDuration: 30,
  })
  const startTime = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
  const endTime = new Date(startTime.getTime() + 30 * 60 * 1000)
  const appointment = await db.orm.public.Appointment.create({
    patientId: patient.id,
    doctorId: doctor.profile.id,
    scheduleId: schedule.id,
    startTime,
    endTime,
    reason: `E2E deletion ${token}`,
    type: "VIDEO",
  })

  const document = await db.orm.public.MedicalDocument.create({
    appointmentId: appointment.id,
    patientId: patient.id,
    uploadedById: patient.id,
    fileName: `patient-report-${token}.pdf`,
    mimeType: "application/pdf",
    sizeBytes: 2048,
    storageKey: `e2e-deletion-doc-${token}`,
    type: "LAB_RESULT",
  })
  const review = await db.orm.public.Review.create({
    patientId: patient.id,
    doctorId: doctor.profile.id,
    appointmentId: appointment.id,
    rating: 5,
    comment: `Review ${token}`,
  })
  const consentLog = await db.orm.public.ConsentLog.create({
    userId: patient.id,
    consentType: "CONSULTATION_DATA_SHARING",
    granted: true,
    ipAddress: "203.0.113.25",
    appointmentId: appointment.id,
    policyVersion: "2026-01",
  })
  const notification = await db.orm.public.Notification.create({
    userId: patient.id,
    type: "SYSTEM",
    title: `Notification ${token}`,
    body: "Fixture notification",
  })
  await db.orm.public.NotificationPreference.upsert({
    create: {
      userId: patient.id,
      appointmentReminder: false,
      pushEnabled: false,
    },
    update: {
      appointmentReminder: false,
      pushEnabled: false,
    },
    conflictOn: ["userId"],
  })
  const pushSubscription = await db.orm.public.PushSubscription.create({
    userId: patient.id,
    endpoint: `https://push.example.test/${token}`,
    p256dh: "fixture-p256dh",
    auth: "fixture-auth",
    userAgent: "E2E Browser",
  })
  const securityAlert = await db.orm.public.SecurityAlert.create({
    userId: patient.id,
    title: `Alert ${token}`,
    message: "Fixture security alert",
  })
  const twoFactor = await createFixtureTwoFactor(patient.id, { enabled: false })
  const chatFromPatient = await db.orm.public.ChatMessage.create({
    senderId: patient.id,
    receiverId: doctor.user.id,
    appointmentId: appointment.id,
    content: `Patient secret message ${token}`,
  })
  const chatToPatient = await db.orm.public.ChatMessage.create({
    senderId: doctor.user.id,
    receiverId: patient.id,
    appointmentId: appointment.id,
    content: `Doctor secret reply ${token}`,
  })
  const verificationEmail = await createFixtureVerification({
    identifier: patient.email,
    value: "legacy-email-verification",
    userId: patient.id,
  })
  const verificationUserId = await createFixtureVerification({
    identifier: patient.id,
    value: "legacy-user-verification",
    userId: patient.id,
  })
  const auditOwnReason = `E2E own reason ${token}`
  const auditTargetReason = `E2E target reason ${token}`
  const auditOwn = await createFixtureAuditLog({
    action: `E2E own action ${token}`,
    actorId: patient.id,
    actorEmail: patient.email,
    reason: auditOwnReason,
  })
  const auditTarget = await createFixtureAuditLog({
    action: `E2E target action ${token}`,
    actorId: counterpart.id,
    actorEmail: counterpart.email,
    targetId: patient.id,
    targetEmail: patient.email,
    reason: auditTargetReason,
  })

  return {
    counterpart,
    doctor,
    appointmentId: appointment.id,
    documentId: document.id,
    reviewId: review.id,
    consentLogId: consentLog.id,
    notificationId: notification.id,
    pushSubscriptionId: pushSubscription.id,
    securityAlertId: securityAlert.id,
    twoFactorId: twoFactor.id,
    auditOwnId: auditOwn.id,
    auditTargetId: auditTarget.id,
    auditOwnReason,
    auditTargetReason,
    chatFromPatientId: chatFromPatient.id,
    chatToPatientId: chatToPatient.id,
    verificationEmailId: verificationEmail.id,
    verificationUserId: verificationUserId.id,
  }
}
