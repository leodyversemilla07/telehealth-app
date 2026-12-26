/**
 * Development seed script.
 *
 * Creates:
 * - 1 admin user (admin@example.com / Admin123!)
 * - 1 doctor user (doctor@example.com / Doctor123!)
 * - 2 patient users (alice@example.com / Patient123!, bob@example.com / Patient123!)
 *
 * Usage: node --import tsx prisma/seed.ts
 */

import "@telehealth/env/load"

if (process.env.NODE_ENV === "production") {
  console.error(
    "Refusing to seed database in production. Set NODE_ENV=development to run seed.",
  )
  process.exit(1)
}

import { randomUUID } from "node:crypto"
import { hashPassword, symmetricEncrypt } from "better-auth/crypto"
import { BigNumber, closeDb, db } from "../src/index.js"

/**
 * Known TOTP base32 secret for the seeded DOCTOR/ADMIN accounts.
 *
 * 2FA is enforced for privileged roles (roles.middleware.ts blocks tRPC and
 * the web layouts redirect to setup when twoFactorEnabled is false). Seeding
 * a fixed secret lets the Playwright E2E suite complete the TOTP challenge
 * (see apps/web/e2e/helpers.ts — E2E_TWO_FACTOR_SECRET).
 */
const E2E_TWO_FACTOR_SECRET = "JBSWY3DPEHPK3PXP"

/**
 * Local-development escape hatch (documented in .env.example): when true the
 * privileged accounts are seeded WITHOUT 2FA — and any 2FA a previous run
 * enabled is torn down again — so local sign-in has no TOTP challenge.
 *
 * Every enforcement point reads the same flag (tRPC RolesMiddleware,
 * Require2FaInterceptor, admin/doctor web layouts, the Playwright helper), so
 * they switch together; apps/api env.validation.ts refuses it in production.
 */
const twoFactorDisabled = process.env.AUTH_DISABLE_2FA === "true"

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set")

const prisma = db

async function upsertUserWithAccount(
  email: string,
  name: string,
  role: "ADMIN" | "DOCTOR" | "PATIENT",
  password: string,
  twoFactorSecret?: string,
) {
  const user = await prisma.orm.public.User.upsert({
    create: { email, name, emailVerified: true, role },
    update: {},
    conflictOn: ["email"],
  })

  const existing = await prisma.orm.public.Account.where({
    userId: user.id,
    providerId: "credential",
  }).first()

  const hash = await hashPassword(password)

  if (existing) {
    await prisma.orm.public.Account.where({ id: existing.id }).updateFirst({
      password: hash,
    })
  } else {
    await prisma.orm.public.Account.create({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: hash,
    })
  }

  if (twoFactorSecret && twoFactorDisabled) {
    // AUTH_DISABLE_2FA local-dev mode: privileged accounts are seeded without
    // 2FA. A re-seed must also undo a previous run that enabled it — the user
    // upsert's `update: {}` never touches twoFactorEnabled, and a leftover TOTP
    // secret would keep sitting in the twoFactor table.
    await prisma.orm.public.User.where({ id: user.id }).updateFirst({
      twoFactorEnabled: false,
    })
    await prisma.orm.public.twoFactor.where({ userId: user.id }).deleteAll()
  } else if (twoFactorSecret) {
    // better-auth stores the TOTP secret (and backup codes) AES-encrypted
    // with the auth secret (symmetricEncrypt → rawEncrypt on a plain-string
    // secret). Replicate that here so the login challenge can decrypt it
    // (see dist/plugins/two-factor/index.mjs — verify-totp does
    // symmetricDecrypt before createOTP).
    const authSecret = process.env.BETTER_AUTH_SECRET
    if (!authSecret) {
      throw new Error(
        "BETTER_AUTH_SECRET is required to seed 2FA-enabled accounts",
      )
    }
    const backupCodes = JSON.stringify(["ABCD-EFGH", "IJKL-MNOP", "QRST-UVWX"])
    const encryptedSecret = await symmetricEncrypt({
      key: authSecret,
      data: twoFactorSecret,
    })
    const encryptedBackupCodes = await symmetricEncrypt({
      key: authSecret,
      data: backupCodes,
    })
    await prisma.orm.public.User.where({ id: user.id }).updateFirst({
      twoFactorEnabled: true,
    })
    await prisma.orm.public.twoFactor.upsert({
      create: {
        id: randomUUID(),
        userId: user.id,
        secret: encryptedSecret,
        backupCodes: encryptedBackupCodes,
        verified: true,
      },
      // Reset backupCodes too: better-auth deletes each code on use, so a
      // re-seed must restore the full set or the printed codes won't verify.
      update: {
        secret: encryptedSecret,
        backupCodes: encryptedBackupCodes,
        verified: true,
      },
      conflictOn: ["userId"],
    })
  }

  return user
}

async function seed() {
  console.log("Seeding database ...")
  if (twoFactorDisabled) {
    console.log(
      " AUTH_DISABLE_2FA=true — privileged accounts will be seeded WITHOUT 2FA",
    )
  }

  // Admin
  const admin = await upsertUserWithAccount(
    "admin@example.com",
    "Admin User",
    "ADMIN",
    "Admin123!",
    E2E_TWO_FACTOR_SECRET,
  )
  console.log(
    ` Admin: ${admin.email} / Admin123! (${twoFactorDisabled ? "2FA disabled" : "2FA enabled"})`,
  )

  // Doctor
  const doctor = await upsertUserWithAccount(
    "doctor@example.com",
    "Dr. Maria Santos",
    "DOCTOR",
    "Doctor123!",
    E2E_TWO_FACTOR_SECRET,
  )

  // Doctor profile
  const profile = await prisma.orm.public.DoctorProfile.upsert({
    create: {
      userId: doctor.id,
      specialty: "General Practice",
      prcLicenseNumber: "PRC-123456",
      prcLicenseExpiry: new Date("2027-12-31"),
      philhealthAccreditation: "PHAC-001",
      bio: "Experienced general practitioner with over 10 years of clinical practice.",
      clinicAddress: "123 Medical Plaza, Makati City",
      pricePerVisit: new BigNumber(500),
      isApproved: true,
    },
    update: {},
    conflictOn: ["userId"],
  })
  console.log(` Doctor: ${doctor.email} / Doctor123! (approved)`)

  // Patients
  const alice = await upsertUserWithAccount(
    "alice@example.com",
    "Alice Johnson",
    "PATIENT",
    "Patient123!",
  )
  await prisma.orm.public.PatientProfile.upsert({
    create: {
      userId: alice.id,
      phone: "+639****6789",
      weight: 55,
      height: 160,
      medicalHistory: {
        allergies: ["Penicillin"],
        conditions: ["Asthma"],
        medications: ["Albuterol inhaler"],
      },
    },
    update: {},
    conflictOn: ["userId"],
  })
  console.log(` Patient: ${alice.email} / Patient123!`)

  const bob = await upsertUserWithAccount(
    "bob@example.com",
    "Bob Smith",
    "PATIENT",
    "Patient123!",
  )
  await prisma.orm.public.PatientProfile.upsert({
    create: {
      userId: bob.id,
      phone: "+639****4321",
      weight: 72,
      height: 175,
      medicalHistory: {
        allergies: [],
        conditions: ["Hypertension"],
        medications: ["Amlodipine 5mg"],
      },
    },
    update: {},
    conflictOn: ["userId"],
  })
  console.log(` Patient: ${bob.email} / Patient123!`)

  // Doctor availability (Mon-Fri, 9 AM - 5 PM, 30 min slots)
  const schedule = await prisma.orm.public.AvailabilitySchedule.upsert({
    create: {
      doctorId: profile.id,
      monday: JSON.stringify(["09:00-17:00"]),
      tuesday: JSON.stringify(["09:00-17:00"]),
      wednesday: JSON.stringify(["09:00-17:00"]),
      thursday: JSON.stringify(["09:00-17:00"]),
      friday: JSON.stringify(["09:00-17:00"]),
      slotDuration: 30,
    },
    update: {},
    conflictOn: ["doctorId"],
  })
  console.log(" Availability: Mon-Fri 09:00-17:00 (30 min slots)")

  // Sample appointment
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(10, 0, 0, 0)
  const appointmentEnd = new Date(tomorrow)
  appointmentEnd.setHours(10, 30, 0, 0)

  await prisma.orm.public.Appointment.upsert({
    create: {
      id: "seed-appointment-1",
      patientId: alice.id,
      doctorId: profile.id,
      scheduleId: schedule.id,
      startTime: tomorrow,
      endTime: appointmentEnd,
      status: "CONFIRMED",
      reason: "Annual check-up",
      symptoms: "Mild fever and cough for 3 days",
      type: "VIDEO",
    },
    update: {},
    conflictOn: ["id"],
  })
  console.log(" Appointment: Alice -> Dr. Santos")

  const twoFactorNote = twoFactorDisabled
    ? "2FA: disabled by AUTH_DISABLE_2FA"
    : "2FA: JBSWY3DPEHPK3PXP"

  console.log("")
  console.log("Seed complete. Credentials:")
  console.log(`   admin@example.com  / Admin123!  (${twoFactorNote})`)
  console.log(`   doctor@example.com / Doctor123!  (${twoFactorNote})`)
  console.log("   alice@example.com  / Patient123!")
  console.log("   bob@example.com    / Patient123!")
  console.log("")
  if (twoFactorDisabled) {
    console.log(
      "   2FA is off (AUTH_DISABLE_2FA) — no TOTP challenge at sign-in.",
    )
  } else {
    console.log(
      "   2FA backup codes (single-use, exact match incl. dash & case):",
    )
    console.log("      ABCD-EFGH   IJKL-MNOP   QRST-UVWX")
  }
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err)
    process.exitCode = 1
  })
  .finally(() => closeDb())
