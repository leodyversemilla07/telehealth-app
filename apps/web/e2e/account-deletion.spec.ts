import { expect, test } from "@playwright/test"
import {
  type AccountDeletionFixtures,
  createAccountDeletionFixtures,
  createFixturePatient,
  deleteAuditLogsForUser,
  deleteFixtureUsers,
  deleteVerificationIds,
  getAccountsByUserId,
  getAuditLogsForUser,
  getChatMessageById,
  getConsentLogById,
  getMedicalDocumentById,
  getNotificationById,
  getNotificationPreferenceByUserId,
  getPatientProfileByUserId,
  getPushSubscriptionById,
  getReviewById,
  getSecurityAlertById,
  getSessionsByUserId,
  getTwoFactorByUserId,
  getUserById,
  getVerificationById,
  uniqueToken,
} from "./db-fixtures"
import { loginAsFixtureUser } from "./helpers"

/**
 * Account deletion and anonymization E2E coverage.
 *
 * A disposable patient with seeded clinical, messaging, consent, preference,
 * security, verification, and audit data deletes their account through the
 * privacy settings UI. The spec verifies the deactivation response, blocked
 * sign-in, anonymized/retained database rows, and cleanup of auth artifacts.
 */

const BASE_URL = process.env.WEB_URL || "http://localhost:3000"

test.describe("Account deletion and anonymization", () => {
  const token = uniqueToken("account-deletion")
  const email = `${token}@example.com`
  const password = "Fixture123!"
  const name = `E2E Delete ${token}`
  const originalPhone = "+63 900 000 0002"
  const originalAddress = `789 Privacy Lane (${token})`
  const originalPhilhealth = `PH-DELETE-${token}`
  const originalMedicalHistory = {
    allergies: ["Latex"],
    conditions: ["Migraine"],
    medications: ["Ibuprofen"],
  }

  let patientId = ""
  let fixtures: AccountDeletionFixtures | undefined

  test.beforeAll(async () => {
    const patient = await createFixturePatient({
      email,
      name,
      password,
      dob: new Date("1985-05-20T00:00:00.000Z"),
      sex: "female",
      phone: originalPhone,
      address: originalAddress,
      philhealthNumber: originalPhilhealth,
      weight: 63.5,
      height: 160,
      medicalHistory: originalMedicalHistory,
    })
    patientId = patient.id
    fixtures = await createAccountDeletionFixtures({ token, patient })
  })

  test.afterAll(async () => {
    if (fixtures) {
      await deleteVerificationIds([
        fixtures.verificationEmailId,
        fixtures.verificationUserId,
      ])
    }
    if (patientId) {
      const anonymizedEmail = `deleted-${patientId}@invalid.telehealth`
      await deleteAuditLogsForUser(patientId, [email, anonymizedEmail])
      await deleteFixtureUsers([patientId])
    }
    if (fixtures) {
      await deleteFixtureUsers([
        fixtures.counterpart.id,
        fixtures.doctor.user.id,
      ])
    }
  })

  test("deletes the account, blocks sign-in, and anonymizes retained records", async ({
    page,
  }) => {
    if (!fixtures) throw new Error("Account deletion fixtures not created")
    const anonymizedEmail = `deleted-${patientId}@invalid.telehealth`

    await loginAsFixtureUser(page, { email, password })
    await page.goto("/patient/settings/privacy")
    await expect(
      page.getByRole("main").getByText("Privacy & Data Consent").first(),
    ).toBeVisible({ timeout: 15_000 })

    await page
      .getByRole("button", { name: "Delete Account", exact: true })
      .click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByText("Delete your account?")).toBeVisible()
    const confirmButton = dialog.getByRole("button", {
      name: "Delete Account",
      exact: true,
    })
    await expect(confirmButton).toBeDisabled()
    await dialog.locator('input[type="checkbox"]').check()
    await expect(confirmButton).toBeEnabled()
    await confirmButton.click()

    await expect(
      page
        .getByText("Your account has been deactivated and anonymized.")
        .first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page).toHaveURL(new URL("/", BASE_URL).toString(), {
      timeout: 15_000,
    })

    // The user row is deactivated and stripped of direct identifiers.
    await expect
      .poll(async () => {
        const user = await getUserById(patientId)
        return {
          email: user?.email,
          emailVerified: user?.emailVerified,
          name: user?.name,
          firstName: user?.firstName,
          middleName: user?.middleName,
          lastName: user?.lastName,
          image: user?.image,
          banned: user?.banned,
          banReason: user?.banReason,
          twoFactorEnabled: user?.twoFactorEnabled,
          lockoutUntil: user?.lockoutUntil,
        }
      })
      .toEqual({
        email: anonymizedEmail,
        emailVerified: false,
        name: null,
        firstName: null,
        middleName: null,
        lastName: null,
        image: null,
        banned: true,
        banReason: "Account deleted by user",
        twoFactorEnabled: false,
        lockoutUntil: null,
      })

    // Patient contact fields are removed; clinical history is retained.
    const profile = await getPatientProfileByUserId(patientId)
    expect(profile?.phone).toBeNull()
    expect(profile?.address).toBeNull()
    expect(profile?.philhealthNumber).toBeNull()
    expect(profile?.dob?.toISOString().slice(0, 10)).toBe("1985-05-20")
    expect(profile?.weight).toBe(63.5)
    expect(profile?.height).toBe(160)
    expect(profile?.medicalHistory).toEqual(originalMedicalHistory)

    // Authentication artifacts and disposable account data are removed.
    expect(await getSessionsByUserId(patientId)).toHaveLength(0)
    expect(await getAccountsByUserId(patientId)).toHaveLength(0)
    expect(await getTwoFactorByUserId(patientId)).toBeNull()
    expect(await getNotificationPreferenceByUserId(patientId)).toBeNull()
    expect(
      await getPushSubscriptionById(fixtures.pushSubscriptionId),
    ).toBeNull()
    expect(await getNotificationById(fixtures.notificationId)).toBeNull()
    expect(await getSecurityAlertById(fixtures.securityAlertId)).toBeNull()
    expect(await getReviewById(fixtures.reviewId)).toBeNull()
    expect(await getVerificationById(fixtures.verificationEmailId)).toBeNull()
    expect(await getVerificationById(fixtures.verificationUserId)).toBeNull()

    // Consent history is retained without the request IP.
    const consent = await getConsentLogById(fixtures.consentLogId)
    expect(consent?.granted).toBe(true)
    expect(consent?.ipAddress).toBeNull()
    expect(consent?.policyVersion).toBe("2026-01")

    // Messages and document filenames are redacted in place.
    expect(
      (await getChatMessageById(fixtures.chatFromPatientId))?.content,
    ).toBe("[Message removed with deleted account]")
    expect((await getChatMessageById(fixtures.chatToPatientId))?.content).toBe(
      "[Message removed with deleted account]",
    )
    expect((await getMedicalDocumentById(fixtures.documentId))?.fileName).toBe(
      "redacted-document",
    )

    // Audit rows are pseudonymized and an anonymization event is recorded.
    const logs = await getAuditLogsForUser(patientId, [email, anonymizedEmail])
    const ownLog = logs.find((log) => log.id === fixtures?.auditOwnId)
    expect(ownLog?.actorEmail).toBe(anonymizedEmail)
    expect(ownLog?.reason).toBeNull()

    const targetLog = logs.find((log) => log.id === fixtures?.auditTargetId)
    expect(targetLog?.actorEmail).toBe(fixtures.counterpart.email)
    expect(targetLog?.targetEmail).toBe(anonymizedEmail)
    expect(targetLog?.reason).toBe(fixtures.auditTargetReason)

    const anonymizedLog = logs.find(
      (log) => log.action === "Anonymized own account",
    )
    expect(anonymizedLog).toMatchObject({
      actorId: patientId,
      actorEmail: anonymizedEmail,
      targetId: patientId,
      targetEmail: anonymizedEmail,
      reason: null,
    })

    // The deactivated account can no longer sign in.
    await page.goto("/sign-in")
    await page.getByLabel(/email/i).fill(email)
    await page.getByLabel("Password", { exact: true }).fill(password)
    await page.getByRole("button", { name: /sign in/i }).click()
    await expect(
      page
        .locator('[role="alert"], [data-sonner-toast]')
        .filter({
          hasText: /invalid/i,
        })
        .first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page).toHaveURL(/\/sign-in/)
    expect(await getSessionsByUserId(patientId)).toHaveLength(0)
  })
})
