import { expect, test } from "@playwright/test"
import {
  createFixtureAuditLog,
  createFixtureDoctor,
  createFixtureSecurityAlert,
  createFixtureUser,
  deleteAuditLogsByIds,
  deleteAuditLogsForTargets,
  deleteFixtureUsers,
  getAuditLogsForTarget,
  getDoctorProfileById,
  getUserByEmail,
  getUserById,
  phtAddDays,
  phtInstant,
  phtToday,
  restoreNotificationPreferences,
  restoreSecurityAlerts,
  snapshotNotificationPreferences,
  snapshotSecurityAlerts,
  uniqueToken,
} from "./db-fixtures"
import { loginAs, trpcGet } from "./helpers"

/**
 * Admin management E2E coverage (SRS F-ADMIN-02..06).
 *
 * Every scenario seeds unique run-tied rows directly through the Prisma 8
 * client and removes them (plus their audit rows) in `afterAll`, so the specs
 * stay repeatable against an accumulated local database. Seeded accounts are
 * never mutated; admin alert read state and notification preferences are
 * snapshotted and restored.
 */

async function pickDateRange(
  page: import("@playwright/test").Page,
  triggerName: RegExp,
  from: string,
  to: string,
) {
  await page.getByRole("button", { name: triggerName }).click()
  await page
    .locator(`td[role="gridcell"][data-value="${from}"]:not([data-outside])`)
    .click()
  await page
    .locator(`td[role="gridcell"][data-value="${to}"]:not([data-outside])`)
    .click()
  await page.keyboard.press("Escape")
}

test.describe("Admin user management (F-ADMIN-02)", () => {
  const token = uniqueToken("admin-user")
  const email = `${token}@example.com`
  const name = `E2E User ${token}`
  const banReason = `E2E ban reason ${token}`

  let userId = ""

  test.afterAll(async () => {
    if (userId) {
      await deleteAuditLogsForTargets([userId])
      await deleteFixtureUsers([userId])
    }
  })

  test("search, promote, ban, and unban persist with audit entries", async ({
    page,
  }) => {
    const user = await createFixtureUser({
      email,
      name,
      role: "PATIENT",
    })
    userId = user.id

    await loginAs(page, "admin")
    await page.goto("/admin/users")
    await expect(
      page.getByRole("main").getByText("Users Management", { exact: true }),
    ).toBeVisible({ timeout: 15_000 })

    const search = page.locator("#admin-user-search")
    await search.fill(email)
    const row = page.getByRole("row").filter({ hasText: email })
    await expect(row).toBeVisible({ timeout: 15_000 })
    await expect(row.getByText("PATIENT", { exact: true })).toBeVisible()

    // Promote: the dialog defaults to ADMIN for a non-admin account.
    await row.getByRole("button", { name: "Promote" }).click()
    const roleDialog = page.getByRole("dialog", {
      name: "Change User Role",
    })
    await expect(roleDialog).toBeVisible()
    await roleDialog
      .getByRole("button", { name: "Confirm Role Change" })
      .click()
    await expect(row.getByText("ADMIN", { exact: true })).toBeVisible({
      timeout: 15_000,
    })
    await expect(row.getByRole("button", { name: "Demote" })).toBeVisible()
    await expect
      .poll(async () => (await getUserById(user.id))?.role)
      .toBe("ADMIN")

    // Ban with a reason.
    await row.getByRole("button", { name: "Ban" }).click()
    const banDialog = page.getByRole("dialog", { name: "Ban User Account" })
    await expect(banDialog).toBeVisible()
    await banDialog.locator("#ban-reason").fill(banReason)
    await banDialog.getByRole("button", { name: "Confirm Ban" }).click()
    await expect(row.getByText("Banned", { exact: true })).toBeVisible({
      timeout: 15_000,
    })
    await expect(row.getByRole("button", { name: "Unban" })).toBeVisible()
    await expect
      .poll(async () => {
        const updated = await getUserById(user.id)
        return { banned: updated?.banned, reason: updated?.banReason }
      })
      .toEqual({ banned: true, reason: banReason })

    // The promoted role and ban survive a reload and a fresh search.
    await page.reload()
    await expect(
      page.getByRole("main").getByText("Users Management", { exact: true }),
    ).toBeVisible({ timeout: 15_000 })
    await page.locator("#admin-user-search").fill(email)
    const reloadedRow = page.getByRole("row").filter({ hasText: email })
    await expect(reloadedRow).toBeVisible({ timeout: 15_000 })
    await expect(reloadedRow.getByText("ADMIN", { exact: true })).toBeVisible()
    await expect(reloadedRow.getByText("Banned", { exact: true })).toBeVisible()

    // Unban restores an active account.
    await reloadedRow.getByRole("button", { name: "Unban" }).click()
    await expect(reloadedRow.getByText("Active", { exact: true })).toBeVisible({
      timeout: 15_000,
    })
    await expect(reloadedRow.getByRole("button", { name: "Ban" })).toBeVisible()
    await expect
      .poll(async () => {
        const updated = await getUserById(user.id)
        return {
          banned: updated?.banned,
          reason: updated?.banReason,
        }
      })
      .toEqual({ banned: false, reason: null })

    const logs = await getAuditLogsForTarget(user.id)
    const actions = logs.map((log) => log.action)
    expect(actions).toContain("Changed role to ADMIN")
    expect(actions).toContain("Banned user")
    expect(actions).toContain("Unbanned user")
    expect(logs.every((log) => log.actorEmail === "admin@example.com")).toBe(
      true,
    )
    const banLog = logs.find((log) => log.action === "Banned user")
    expect(banLog?.reason).toBe(banReason)
  })
})

test.describe("Admin doctor verification (F-ADMIN-03)", () => {
  const token = uniqueToken("admin-doctor")
  const email = `${token}@example.com`
  const name = `Dr. E2E ${token}`
  const firstReason = `Missing PRC document ${token}`
  const revokeReason = `Expired PRC license ${token}`

  let fixtureUserId = ""
  let profileId = ""

  test.afterAll(async () => {
    if (profileId) {
      await deleteAuditLogsForTargets([profileId])
    }
    if (fixtureUserId) {
      await deleteFixtureUsers([fixtureUserId])
    }
  })

  test("reject, approve, verify, unverify, and revoke persist with audit entries", async ({
    page,
  }) => {
    const fixture = await createFixtureDoctor({
      token,
      email,
      name,
    })
    fixtureUserId = fixture.user.id
    profileId = fixture.profile.id

    await loginAs(page, "admin")
    await page.goto("/admin/doctors")
    await expect(
      page.getByRole("main").getByText("Doctor Verification", { exact: true }),
    ).toBeVisible({ timeout: 15_000 })

    await page.locator("#admin-doctor-search").fill(email)
    const row = page.getByRole("row").filter({ hasText: email })
    await expect(row).toBeVisible({ timeout: 15_000 })
    await expect(row.getByText("Pending", { exact: true })).toBeVisible()

    // Reject with a reason.
    await row.getByRole("button", { name: "Reject" }).click()
    const rejectDialog = page.getByRole("dialog", {
      name: "Reject application",
    })
    await expect(rejectDialog).toBeVisible()
    await rejectDialog.getByLabel("Rejection reason").fill(firstReason)
    await rejectDialog
      .getByRole("button", { name: "Confirm rejection" })
      .click()
    await expect(row.getByText("Rejected", { exact: true })).toBeVisible({
      timeout: 15_000,
    })
    await expect(row.getByText(firstReason)).toBeVisible()
    await expect
      .poll(async () => {
        const profile = await getDoctorProfileById(profileId)
        return {
          approved: profile?.isApproved,
          verified: profile?.isVerified,
          reason: profile?.rejectionReason,
        }
      })
      .toEqual({
        approved: false,
        verified: false,
        reason: firstReason,
      })

    // Approve the fixture doctor.
    await row.getByRole("button", { name: "Approve" }).click()
    await expect(row.getByText("Approved", { exact: true })).toBeVisible({
      timeout: 15_000,
    })
    await expect(row.getByRole("button", { name: "Verify" })).toBeVisible()
    await expect
      .poll(async () => {
        const profile = await getDoctorProfileById(profileId)
        return { approved: profile?.isApproved, verified: profile?.isVerified }
      })
      .toEqual({ approved: true, verified: false })

    // Verify credentials (PRC verification badge).
    await row.getByRole("button", { name: "Verify" }).click()
    await expect(row.getByText("Verified", { exact: true })).toBeVisible({
      timeout: 15_000,
    })
    await expect(row.getByRole("button", { name: "Unverify" })).toBeVisible()
    await expect
      .poll(async () => {
        const profile = await getDoctorProfileById(profileId)
        return {
          verified: profile?.isVerified,
          hasVerifiedAt: profile?.verifiedAt instanceof Date,
        }
      })
      .toEqual({ verified: true, hasVerifiedAt: true })

    // Unverify removes the badge.
    await row.getByRole("button", { name: "Unverify" }).click()
    await expect(row.getByText("Verified", { exact: true })).toHaveCount(0, {
      timeout: 15_000,
    })
    await expect(row.getByRole("button", { name: "Verify" })).toBeVisible()
    await expect
      .poll(async () => {
        const profile = await getDoctorProfileById(profileId)
        return {
          verified: profile?.isVerified,
          verifiedAt: profile?.verifiedAt ?? null,
        }
      })
      .toEqual({ verified: false, verifiedAt: null })

    // Revoke approval with a second reason.
    await row.getByRole("button", { name: "Revoke" }).click()
    const revokeDialog = page.getByRole("dialog", {
      name: "Revoke doctor approval",
    })
    await expect(revokeDialog).toBeVisible()
    await revokeDialog.getByLabel("Rejection reason").fill(revokeReason)
    await revokeDialog
      .getByRole("button", { name: "Confirm rejection" })
      .click()
    await expect(row.getByText("Rejected", { exact: true })).toBeVisible({
      timeout: 15_000,
    })
    await expect(row.getByText(revokeReason)).toBeVisible()
    await expect
      .poll(async () => {
        const profile = await getDoctorProfileById(profileId)
        return {
          approved: profile?.isApproved,
          verified: profile?.isVerified,
          reason: profile?.rejectionReason,
        }
      })
      .toEqual({
        approved: false,
        verified: false,
        reason: revokeReason,
      })

    // Rejected status survives a reload and a fresh search.
    await page.reload()
    await expect(
      page.getByRole("main").getByText("Doctor Verification", { exact: true }),
    ).toBeVisible({ timeout: 15_000 })
    await page.locator("#admin-doctor-search").fill(email)
    const reloadedRow = page.getByRole("row").filter({ hasText: email })
    await expect(reloadedRow).toBeVisible({ timeout: 15_000 })
    await expect(
      reloadedRow.getByText("Rejected", { exact: true }),
    ).toBeVisible()
    await expect(reloadedRow.getByText(revokeReason)).toBeVisible()

    const actions = (await getAuditLogsForTarget(profileId)).map(
      (log) => log.action,
    )
    expect(actions).toContain(`Rejected doctor: ${firstReason}`)
    expect(actions).toContain("Approved doctor")
    expect(actions).toContain("Verified doctor credentials")
    expect(actions).toContain("Removed doctor verification")
    expect(actions).toContain(`Rejected doctor: ${revokeReason}`)
  })
})

test.describe("Admin audit logs (F-ADMIN-04)", () => {
  const token = uniqueToken("admin-audit")
  const actorToken = uniqueToken("admin-actor")
  const today = phtToday()
  const tomorrow = phtAddDays(today, 1)
  const olderDay = phtAddDays(today, -10)
  const logIds: string[] = []

  test.afterAll(async () => {
    await deleteAuditLogsByIds(logIds)
  })

  test("search, date range, and server-side pagination filter the audit trail", async ({
    page,
  }) => {
    const admin = await getUserByEmail("admin@example.com")
    if (!admin) throw new Error("the seed provides the admin account")

    const todayBase = phtInstant(today, "12:00:00").getTime()
    for (let i = 0; i < 12; i++) {
      const log = await createFixtureAuditLog({
        action: `E2E audit ${token} #${String(i).padStart(2, "0")}`,
        actorId: admin.id,
        actorEmail:
          i === 0
            ? `actor-${actorToken}@example.com`
            : `actor-${token}@example.com`,
        targetEmail: `target-${token}@example.com`,
        reason: `reason ${token} #${String(i).padStart(2, "0")}`,
        timestamp: new Date(todayBase + i * 60_000),
      })
      logIds.push(log.id)
    }
    const olderBase = phtInstant(olderDay, "12:00:00").getTime()
    for (let i = 0; i < 3; i++) {
      const log = await createFixtureAuditLog({
        action: `E2E audit ${token} old #${i}`,
        actorId: admin.id,
        actorEmail: `actor-${token}@example.com`,
        targetEmail: `target-${token}@example.com`,
        reason: `old ${token} #${i}`,
        timestamp: new Date(olderBase + i * 60_000),
      })
      logIds.push(log.id)
    }

    await loginAs(page, "admin")
    await page.goto("/admin/audit-logs")
    await expect(
      page.getByRole("main").getByText("Audit Logs", { exact: true }).first(),
    ).toBeVisible({ timeout: 15_000 })

    const search = page.locator("#admin-audit-search")

    // Actor-only search matches the one event whose actor email carries it.
    await search.fill(actorToken)
    await expect(page.getByText("Showing 1 of 1 events")).toBeVisible({
      timeout: 15_000,
    })
    await expect(
      page.locator("tbody tr").filter({ hasText: actorToken }),
    ).toHaveCount(1)

    // Action/token search spans all 15 fixture rows (12 today + 3 older),
    // paginated 10 per page on the server.
    await search.fill(token)
    await expect(page.getByText("Showing 10 of 15 events")).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText(/Page 1 of 2/)).toBeVisible()
    await expect(page.locator("tbody tr")).toHaveCount(10)

    // Narrowing to today/tomorrow drops the 3 older rows, leaving 12.
    await pickDateRange(page, /filter by date range/i, today, tomorrow)
    await expect(page.getByText("Showing 10 of 12 events")).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText(/Page 1 of 2/)).toBeVisible()
    await expect(page.locator("tbody tr")).toHaveCount(10)

    await page.getByLabel("Go to next page").click()
    await expect(page.getByText("Showing 2 of 12 events")).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText(/Page 2 of 2/)).toBeVisible()
    await expect(page.locator("tbody tr")).toHaveCount(2)

    // API agreement for the same filters.
    const apiResult = await trpcGet<{
      total: number
      items: Array<{ action: string; actorEmail: string }>
    }>(page.request, "auditLogs.list", {
      search: token,
      from: today,
      to: tomorrow,
      limit: 10,
      offset: 10,
    })
    expect(apiResult.total).toBe(12)
    expect(apiResult.items).toHaveLength(2)
  })
})

test.describe("Admin reports (F-ADMIN-05)", () => {
  const token = uniqueToken("admin-report")
  const today = phtToday()
  const tomorrow = phtAddDays(today, 1)
  const historicalDate = (() => {
    const year = 1950 + Math.floor(Math.random() * 150)
    const month = 1 + Math.floor(Math.random() * 12)
    const day = 1 + Math.floor(Math.random() * 28)
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
  })()

  let todayLogId = ""
  let historicalLogId = ""

  test.afterAll(async () => {
    await deleteAuditLogsByIds([todayLogId, historicalLogId].filter(Boolean))
  })

  test("reports render for a selected PHT date range and scope activity", async ({
    page,
  }) => {
    const admin = await getUserByEmail("admin@example.com")
    if (!admin) throw new Error("the seed provides the admin account")

    const todayLog = await createFixtureAuditLog({
      action: `E2E report ${token}`,
      actorId: admin.id,
      actorEmail: admin.email,
      targetEmail: `report-${token}@example.com`,
      reason: `report range ${token}`,
      timestamp: phtInstant(today, "12:00:00"),
    })
    todayLogId = todayLog.id
    const historicalAction = `E2E historical report ${token}`
    const historicalLog = await createFixtureAuditLog({
      action: historicalAction,
      actorId: admin.id,
      actorEmail: admin.email,
      reason: `historical ${token}`,
      timestamp: phtInstant(historicalDate, "12:00:00"),
    })
    historicalLogId = historicalLog.id

    await loginAs(page, "admin")
    await page.goto("/admin/reports")
    await expect(
      page.getByRole("main").getByText("Reports", { exact: true }).first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText("Completion Rate")).toBeVisible()
    await expect(page.getByText("(filtered)")).toHaveCount(0)

    // A fresh historical day exercises backend range scoping without the
    // 60-second report cache key colliding with an earlier run.
    const historicalReport = await trpcGet<{
      auditLogCount: number
      totalAppointments: number
      recentAuditLogs: Array<{ id: string; action: string }>
      auditLogsByAction: Array<{ action: string; count: number }>
    }>(page.request, "admin.reports", {
      from: historicalDate,
      to: historicalDate,
    })
    expect(
      historicalReport.recentAuditLogs.some(
        (log) => log.id === historicalLog.id,
      ),
    ).toBe(true)
    expect(
      historicalReport.auditLogsByAction.find(
        (entry) => entry.action === historicalAction,
      )?.count,
    ).toBeGreaterThanOrEqual(1)
    expect(historicalReport.totalAppointments).toBe(0)

    // Select today..tomorrow in the reports UI.
    await pickDateRange(page, /filter audit events by date/i, today, tomorrow)
    await expect(page.getByText("(filtered)")).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText(/in the selected range/)).toBeVisible()

    const selectedReport = await trpcGet<{
      auditLogCount: number
      recentAuditLogs: unknown[]
    }>(page.request, "admin.reports", { from: today, to: tomorrow })
    await expect(
      page.getByText(
        `Showing ${selectedReport.recentAuditLogs.length} of ${selectedReport.auditLogCount} audit events`,
      ),
    ).toBeVisible()

    // Clearing the range removes the filtered markers.
    await page.getByRole("button", { name: "Clear", exact: true }).click()
    await expect(page.getByText("(filtered)")).toHaveCount(0)
  })
})

test.describe("Admin alerts and notification preferences (F-ADMIN-06)", () => {
  const token = uniqueToken("admin-alert")
  const alertTitle = `E2E alert ${token}`
  const alertMessage = `Fixture security alert ${token}`

  let adminId = ""
  let fixtureAlertId = ""
  let alertSnapshot: Awaited<ReturnType<typeof snapshotSecurityAlerts>> = []
  let preferencesSnapshot: Awaited<
    ReturnType<typeof snapshotNotificationPreferences>
  > = null

  test.beforeAll(async () => {
    const admin = await getUserByEmail("admin@example.com")
    if (!admin) throw new Error("the seed provides the admin account")
    adminId = admin.id
    alertSnapshot = await snapshotSecurityAlerts(admin.id)
    preferencesSnapshot = await snapshotNotificationPreferences(admin.id)
    const alert = await createFixtureSecurityAlert({
      userId: admin.id,
      title: alertTitle,
      message: alertMessage,
    })
    fixtureAlertId = alert.id
  })

  test.afterAll(async () => {
    if (fixtureAlertId) {
      await restoreSecurityAlerts(
        alertSnapshot,
        [fixtureAlertId].filter(Boolean),
      )
    }
    if (adminId) {
      await restoreNotificationPreferences(adminId, preferencesSnapshot)
    }
  })

  test("marks all security alerts read and persists it across reloads", async ({
    page,
  }) => {
    await loginAs(page, "admin")
    await page.goto("/admin/settings/alerts")
    await expect(
      page.getByRole("heading", { name: "Security Alerts" }),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(alertTitle)).toBeVisible()

    const markAllRead = page.getByRole("button", {
      name: "Mark all security alerts as read",
    })
    await expect(markAllRead).toBeEnabled()
    await markAllRead.click()

    await expect(page.getByText("Security alerts marked as read")).toBeVisible()
    await expect(markAllRead).toBeDisabled({ timeout: 15_000 })
    await expect
      .poll(async () => {
        const alerts = await trpcGet<Array<{ id: string; read: boolean }>>(
          page.request,
          "securityAlerts.list",
        )
        return alerts.find((alert) => alert.id === fixtureAlertId)?.read
      })
      .toBe(true)

    await page.reload()
    await expect(page.getByText(alertTitle)).toBeVisible({
      timeout: 15_000,
    })
    await expect(
      page.getByRole("button", {
        name: "Mark all security alerts as read",
      }),
    ).toBeDisabled()

    const afterReload = await trpcGet<Array<{ id: string; read: boolean }>>(
      page.request,
      "securityAlerts.list",
    )
    expect(afterReload.every((alert) => alert.read)).toBe(true)
  })

  test("notification preferences persist and restore cleanly", async ({
    page,
  }) => {
    await loginAs(page, "admin")
    await page.goto("/admin/settings/notifications")
    await expect(
      page.getByText("Notification Preferences", { exact: true }).first(),
    ).toBeVisible({ timeout: 15_000 })

    const initial = await trpcGet<{
      appointmentReminder: boolean
      pushEnabled: boolean
    }>(page.request, "notifications.preferences")

    const reminderSwitch = page.getByRole("switch", {
      name: "Appointment Reminders",
    })
    const pushSwitch = page.getByRole("switch", {
      name: "Push Notifications",
    })
    const nextReminder = !initial.appointmentReminder
    const nextPush = !initial.pushEnabled

    await expect(reminderSwitch).toHaveAttribute(
      "aria-checked",
      String(initial.appointmentReminder),
    )
    await expect(pushSwitch).toHaveAttribute(
      "aria-checked",
      String(initial.pushEnabled),
    )

    await reminderSwitch.click()
    await expect(reminderSwitch).toHaveAttribute(
      "aria-checked",
      String(nextReminder),
    )
    await expect
      .poll(async () => {
        const prefs = await snapshotNotificationPreferences(adminId)
        return prefs?.appointmentReminder
      })
      .toBe(nextReminder)

    await pushSwitch.click()
    await expect(pushSwitch).toHaveAttribute("aria-checked", String(nextPush))
    await expect
      .poll(async () => {
        const prefs = await snapshotNotificationPreferences(adminId)
        return prefs?.pushEnabled
      })
      .toBe(nextPush)

    await page.reload()
    await expect(
      page.getByText("Notification Preferences", { exact: true }).first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(
      page.getByRole("switch", { name: "Appointment Reminders" }),
    ).toHaveAttribute("aria-checked", String(nextReminder))
    await expect(
      page.getByRole("switch", { name: "Push Notifications" }),
    ).toHaveAttribute("aria-checked", String(nextPush))

    const persisted = await trpcGet<{
      appointmentReminder: boolean
      pushEnabled: boolean
    }>(page.request, "notifications.preferences")
    expect(persisted.appointmentReminder).toBe(nextReminder)
    expect(persisted.pushEnabled).toBe(nextPush)
  })
})
