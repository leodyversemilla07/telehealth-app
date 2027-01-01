import { expect, test } from "@playwright/test"
import {
  createFixturePatient,
  deleteAuditLogsForUser,
  deleteFixtureUsers,
  expireFixtureSession,
  getAuditLogsForUser,
  getSecurityAlertsByUserId,
  getSessionById,
  getSessionsByUserId,
  uniqueToken,
} from "./db-fixtures"
import { loginAsFixtureUser, trpcGet } from "./helpers"

/**
 * Session management and expiry E2E coverage (SRS F-AUTH-05).
 *
 * Signs a disposable patient in on two browser contexts, verifies the
 * configured session lifetime, revokes the other device through the settings
 * UI, confirms the revoked session can no longer access protected pages or
 * APIs, and asserts expiry enforcement by moving the current session's
 * expiresAt into the past.
 */

const BASE_URL = process.env.WEB_URL || "http://localhost:3000"

type SessionSummary = {
  id: string
  ipAddress: string | null
  userAgent: string | null
  createdAt: string
  expiresAt: string
  isCurrent: boolean
}

test.describe("Session management and expiry (F-AUTH-05)", () => {
  const token = uniqueToken("sessions")
  const email = `${token}@example.com`
  const password = "Fixture123!"

  let patientId = ""

  test.afterAll(async () => {
    if (patientId) {
      await deleteAuditLogsForUser(patientId, [email])
      await deleteFixtureUsers([patientId])
    }
  })

  test("shows current session, revokes another device, and enforces expiry", async ({
    page,
    browser,
  }) => {
    const patient = await createFixturePatient({
      email,
      name: `E2E Sessions ${token}`,
      password,
    })
    patientId = patient.id

    await loginAsFixtureUser(page, { email, password })
    await page.goto("/patient/settings/sessions")
    await expect(
      page.getByRole("main").getByText("Browser Sessions").first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText("Current", { exact: true })).toBeVisible()

    const initialSessions = await trpcGet<SessionSummary[]>(
      page.request,
      "users.sessions",
    )
    expect(initialSessions).toHaveLength(1)
    const currentSession = initialSessions[0]
    if (!currentSession) throw new Error("No current session returned")
    expect(currentSession.isCurrent).toBe(true)

    const currentRow = await getSessionById(currentSession.id)
    if (!currentRow) throw new Error("Current session missing from database")
    const configuredSeconds =
      Number(process.env.SESSION_EXPIRY_SECONDS) || 60 * 60 * 24 * 7
    const lifetimeSeconds =
      (currentRow.expiresAt.getTime() - currentRow.createdAt.getTime()) / 1000
    expect(Math.abs(lifetimeSeconds - configuredSeconds)).toBeLessThanOrEqual(5)

    // A second browser context creates another active device session.
    const secondContext = await browser.newContext({ baseURL: BASE_URL })
    const secondPage = await secondContext.newPage()
    try {
      await loginAsFixtureUser(secondPage, { email, password })

      const twoSessions = await trpcGet<SessionSummary[]>(
        page.request,
        "users.sessions",
      )
      expect(twoSessions).toHaveLength(2)
      const otherSession = twoSessions.find(
        (session) => session.id !== currentSession.id,
      )
      if (!otherSession) throw new Error("Second session not found")

      await page.reload()
      await expect(
        page.getByRole("main").getByText("Browser Sessions").first(),
      ).toBeVisible({ timeout: 15_000 })
      const revokeButton = page.getByRole("button", { name: "Revoke" })
      await expect(revokeButton).toHaveCount(1, { timeout: 15_000 })
      await expect(revokeButton).toBeVisible()
      await expect(page.getByText("Current", { exact: true })).toHaveCount(1)
      await expect(page.getByText("Revoke", { exact: true })).toHaveCount(1)

      await revokeButton.click()
      await expect(page.getByText("Session revoked").first()).toBeVisible({
        timeout: 15_000,
      })
      await expect
        .poll(async () => await getSessionById(otherSession.id))
        .toBeNull()
      await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(
        0,
        { timeout: 15_000 },
      )
      await expect(page.getByText("Current", { exact: true })).toHaveCount(1)

      const remaining = await getSessionsByUserId(patientId)
      expect(remaining.map((session) => session.id)).toEqual([
        currentSession.id,
      ])

      const logs = await getAuditLogsForUser(patientId, [email])
      const revokeLog = logs.find(
        (log) => log.action === "Revoked active session",
      )
      expect(revokeLog?.reason).toBe(`Session ID: ${otherSession.id}`)

      const alerts = await getSecurityAlertsByUserId(patientId)
      expect(
        alerts.some(
          (alert) =>
            alert.title === "Device Session Revoked" &&
            alert.message.includes(otherSession.id),
        ),
      ).toBe(true)

      // The revoked browser loses API and page access.
      const revokedApi = await secondPage.request.get("/api/trpc/users.me")
      expect(revokedApi.ok()).toBe(false)
      await secondPage.goto("/patient/dashboard")
      await expect(secondPage).toHaveURL(/\/sign-in/, { timeout: 15_000 })
    } finally {
      await secondContext.close()
    }

    // Moving the current session past its expiry blocks API and page access.
    await expireFixtureSession(currentSession.id)
    const expiredApi = await page.request.get("/api/trpc/users.me")
    expect(expiredApi.ok()).toBe(false)
    await page.goto("/patient/dashboard")
    await expect(page).toHaveURL(/\/sign-in/, { timeout: 15_000 })
  })
})
