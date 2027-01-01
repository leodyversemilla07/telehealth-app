import { expect, test } from "@playwright/test"
import { verifyPassword } from "better-auth/crypto"
import {
  createFixturePatient,
  createFixtureVerification,
  deleteAuditLogsForUser,
  deleteFixtureUsers,
  deleteVerificationIds,
  getAccountsByUserId,
  getVerificationByToken,
  uniqueToken,
} from "./db-fixtures"
import { trpcGet } from "./helpers"

/**
 * Password reset flow E2E coverage (SRS F-AUTH-04).
 *
 * Local email delivery is intentionally disabled (RESEND_API_KEY=""), so the
 * spec seeds Better Auth's `reset-password:<token>` Verification row directly
 * and exercises the same UI/API path the emailed link would reach. It covers
 * missing/short/mismatched input validation, invalid/expired tokens, a
 * successful one-time reset, old-password rejection, and sign-in with the new
 * password.
 */

test.describe("Password reset (F-AUTH-04)", () => {
  const token = uniqueToken("reset-password")
  const email = `${token}@example.com`
  const name = `E2E Reset ${token}`
  const oldPassword = "Fixture123!"
  const newPassword = "ResetPassword456!"

  let userId = ""
  let validToken = ""
  let expiredToken = ""
  const verificationIds: string[] = []

  test.beforeAll(async () => {
    const patient = await createFixturePatient({
      email,
      name,
      password: oldPassword,
    })
    userId = patient.id
    validToken = `valid-${token}`
    expiredToken = `expired-${token}`

    const validVerification = await createFixtureVerification({
      userId,
      token: validToken,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    })
    const expiredVerification = await createFixtureVerification({
      userId,
      token: expiredToken,
      expiresAt: new Date(Date.now() - 60 * 1000),
    })
    verificationIds.push(validVerification.id, expiredVerification.id)
  })

  test.afterAll(async () => {
    if (verificationIds.length > 0) {
      await deleteVerificationIds(verificationIds)
    }
    if (userId) {
      await deleteAuditLogsForUser(userId, [email])
      await deleteFixtureUsers([userId])
    }
  })

  test("validates tokens/passwords, resets once, and sign-in uses the new password", async ({
    page,
  }) => {
    // Missing token.
    await page.goto("/reset-password")
    await page.locator("#password").fill(newPassword)
    await page.locator("#confirmPassword").fill(newPassword)
    await page.getByRole("button", { name: "Reset password" }).click()
    await expect(
      page.getByText("Missing reset token. Use the link from your email."),
    ).toBeVisible()

    // Too-short password (client validation).
    await page.goto(`/reset-password?token=${validToken}`)
    await page.locator("#password").fill("short")
    await page.locator("#confirmPassword").fill("short")
    await page.getByRole("button", { name: "Reset password" }).click()
    await expect(
      page.getByText("Password must be at least 8 characters."),
    ).toBeVisible()

    // Mismatched confirmation.
    await page.locator("#password").fill(newPassword)
    await page.locator("#confirmPassword").fill("DifferentPassword456!")
    await page.getByRole("button", { name: "Reset password" }).click()
    await expect(page.getByText("Passwords do not match.")).toBeVisible()
    expect(await getVerificationByToken(validToken)).not.toBeNull()

    // Unknown token is rejected by Better Auth.
    await page.goto(`/reset-password?token=unknown-${token}`)
    await page.locator("#password").fill(newPassword)
    await page.locator("#confirmPassword").fill(newPassword)
    await page.getByRole("button", { name: "Reset password" }).click()
    await expect(page.getByText(/invalid token/i)).toBeVisible({
      timeout: 15_000,
    })

    // Expired token is rejected and not usable.
    await page.goto(`/reset-password?token=${expiredToken}`)
    await page.locator("#password").fill(newPassword)
    await page.locator("#confirmPassword").fill(newPassword)
    await page.getByRole("button", { name: "Reset password" }).click()
    await expect(page.getByText(/invalid token/i)).toBeVisible({
      timeout: 15_000,
    })

    // Valid token resets the password exactly once.
    await page.goto(`/reset-password?token=${validToken}`)
    await page.locator("#password").fill(newPassword)
    await page.locator("#confirmPassword").fill(newPassword)
    await page.getByRole("button", { name: "Reset password" }).click()
    await expect(
      page.getByRole("heading", { name: "Password updated" }),
    ).toBeVisible({ timeout: 15_000 })
    await expect(
      page.getByText("Password reset successfully!").first(),
    ).toBeVisible()
    await expect
      .poll(async () => await getVerificationByToken(validToken))
      .toBeNull()

    // Reusing the consumed token fails.
    await page.goto(`/reset-password?token=${validToken}`)
    await page.locator("#password").fill("AnotherPassword789!")
    await page.locator("#confirmPassword").fill("AnotherPassword789!")
    await page.getByRole("button", { name: "Reset password" }).click()
    await expect(page.getByText(/invalid token/i)).toBeVisible({
      timeout: 15_000,
    })

    // The credential row must contain the new password and reject the old one.
    await expect
      .poll(async () => {
        const accounts = await getAccountsByUserId(userId)
        const credential = accounts.find(
          (account) => account.providerId === "credential",
        )
        if (!credential?.password) return false
        return verifyPassword({
          hash: credential.password,
          password: newPassword,
        })
      })
      .toBe(true)

    // The old password is rejected...
    await page.goto("/sign-in")
    await page.getByLabel(/email/i).fill(email)
    await page.getByLabel("Password", { exact: true }).fill(oldPassword)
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

    // Reload so the sign-in action starts from a clean form state.
    await page.goto("/sign-in")
    await page.getByLabel(/email/i).fill(email)
    await page.getByLabel("Password", { exact: true }).fill(newPassword)
    await page.getByRole("button", { name: /sign in/i }).click()
    await expect(page).toHaveURL(/\/patient\/dashboard/, {
      timeout: 15_000,
    })

    const me = await trpcGet<{ user: { id: string; email: string } }>(
      page.request,
      "users.me",
    )
    expect(me.user.id).toBe(userId)
    expect(me.user.email).toBe(email)
  })
})
