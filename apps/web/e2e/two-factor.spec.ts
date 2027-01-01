import { readFile } from "node:fs/promises"
import { expect, test } from "@playwright/test"
import {
  createFixturePatient,
  deleteAuditLogsForUser,
  deleteFixtureUsers,
  getTwoFactorByUserId,
  getUserById,
  uniqueToken,
} from "./db-fixtures"
import {
  loginAsFixtureUser,
  logoutViaUi,
  rawSecretFromTotpUri,
  totp,
} from "./helpers"

/**
 * Two-factor authentication E2E coverage (SRS F-AUTH-10).
 *
 * A disposable patient enrolls TOTP through the settings wizard, downloads
 * the generated backup codes, signs out, completes the sign-in challenge with
 * a backup code, and disables 2FA with their password. Database rows are
 * asserted at each stage.
 */

test.describe("Two-factor authentication (F-AUTH-10)", () => {
  const token = uniqueToken("two-factor")
  const email = `${token}@example.com`
  const password = "Fixture123!"

  let patientId = ""

  test.afterAll(async () => {
    if (patientId) {
      await deleteAuditLogsForUser(patientId, [email])
      await deleteFixtureUsers([patientId])
    }
  })

  test("enables TOTP, exposes backup codes, challenges sign-in, and disables", async ({
    page,
  }) => {
    const patient = await createFixturePatient({
      email,
      name: `E2E 2FA ${token}`,
      password,
    })
    patientId = patient.id

    await loginAsFixtureUser(page, { email, password })
    await page.goto("/patient/settings/two-factor")
    await expect(
      page.getByRole("main").getByText("Two-Factor Authentication").first(),
    ).toBeVisible({ timeout: 15_000 })

    const enableButton = page.getByRole("button", {
      name: "Enable Two-Factor Authentication",
    })
    await expect(enableButton).toBeVisible()
    await enableButton.click()
    await page.locator("#enable-2fa-password").fill(password)

    const enableResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/auth/two-factor/enable") &&
        response.request().method() === "POST",
    )
    await page.getByRole("button", { name: "Continue" }).click()
    const enableResponse = await enableResponsePromise
    expect(enableResponse.ok()).toBe(true)
    const enableData = (await enableResponse.json()) as {
      method: string
      totpURI: string
      backupCodes: string[]
    }
    expect(enableData.method).toBe("totp")
    expect(enableData.totpURI).toMatch(/^otpauth:\/\//)
    expect(enableData.backupCodes.length).toBeGreaterThan(0)

    const rawSecret = rawSecretFromTotpUri(enableData.totpURI)
    await expect(page.locator("#enable-2fa-code")).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText("Step 2: Scan QR code")).toBeVisible()
    await page.locator("#enable-2fa-code").fill(totp(rawSecret))
    const verifyResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/auth/two-factor/verify-totp") &&
        response.request().method() === "POST",
    )
    await page.getByRole("button", { name: "Verify & Enable" }).click()
    const verifyResponse = await verifyResponsePromise
    const verifyData = (await verifyResponse.json()) as {
      backupCodes?: string[]
    }

    await expect(page.getByText("Step 3: Save your backup codes")).toBeVisible({
      timeout: 15_000,
    })
    const verifyBackupCodes = verifyData.backupCodes ?? []
    const displayedCodes =
      verifyBackupCodes.length > 0 ? verifyBackupCodes : enableData.backupCodes
    expect(displayedCodes.length).toBeGreaterThan(0)

    const downloadPromise = page.waitForEvent("download", { timeout: 15_000 })
    await page.getByRole("button", { name: "Download" }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe("telehealth-2fa-backup-codes.txt")
    const downloadedPath = await download.path()
    if (!downloadedPath) throw new Error("Backup code download has no path")
    const downloadedCodes = (await readFile(downloadedPath, "utf8")).split("\n")
    expect(downloadedCodes).toEqual(enableData.backupCodes)

    await page.getByRole("button", { name: "Done" }).click()
    await expect(
      page.getByText("Two-factor authentication is enabled"),
    ).toBeVisible({ timeout: 15_000 })
    await expect(enableButton).toHaveCount(0)
    await expect(
      page.getByRole("button", {
        name: "Disable Two-Factor Authentication",
      }),
    ).toBeVisible()

    await expect
      .poll(async () => (await getUserById(patientId))?.twoFactorEnabled)
      .toBe(true)
    const enrolled = await getTwoFactorByUserId(patientId)
    expect(enrolled?.verified).toBe(true)

    // After signing out, signing in requires the 2FA challenge.
    await logoutViaUi(page)
    const backupCode = enableData.backupCodes[0]
    if (!backupCode) throw new Error("No backup code was returned")
    await loginAsFixtureUser(
      page,
      { email, password },
      {
        verificationCode: backupCode,
        expectedUrl: /\/patient\/dashboard/,
      },
    )

    // Disable 2FA with the account password.
    await page.goto("/patient/settings/two-factor")
    await expect(
      page.getByText("Two-factor authentication is enabled"),
    ).toBeVisible({ timeout: 15_000 })
    await page
      .getByRole("button", { name: "Disable Two-Factor Authentication" })
      .click()
    await page.locator("#disable-2fa-password").fill(password)
    await page.getByRole("button", { name: "Disable 2FA", exact: true }).click()
    await expect(page.getByText("2FA disabled").first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(
      page.getByRole("button", { name: "Enable Two-Factor Authentication" }),
    ).toBeVisible({ timeout: 15_000 })

    await expect
      .poll(async () => (await getUserById(patientId))?.twoFactorEnabled)
      .toBe(false)
    await expect
      .poll(async () => await getTwoFactorByUserId(patientId))
      .toBeNull()
  })
})
