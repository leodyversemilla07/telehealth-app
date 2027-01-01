import { BigNumber, db } from "@telehealth/db"
import { loadRootEnv } from "@telehealth/env"
import { hashPassword } from "better-auth/crypto"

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
}): Promise<FixtureUser> {
  const user = await createFixtureUser({
    email: input.email,
    name: input.name,
    role: "PATIENT",
    password: input.password,
  })
  await db.orm.public.PatientProfile.create({
    userId: user.id,
    weight: 60,
    height: 165,
    medicalHistory: {},
  })
  return user
}

export async function createFixtureDoctor(input: {
  token: string
  email: string
  name: string
  specialty?: string
  pricePerVisit?: number
}): Promise<FixtureDoctor> {
  const user = await createFixtureUser({
    email: input.email,
    name: input.name,
    role: "DOCTOR",
  })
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
