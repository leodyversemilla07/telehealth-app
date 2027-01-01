import {
  type APIRequestContext,
  type Browser,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test"
import {
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  formatPHTFull,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import { expectPageAccessible } from "./a11y"
import {
  type BookableSlot,
  cancelAppointmentAsPatient,
  findFutureSlot,
  loginAs,
  trpcGet,
  trpcPost,
} from "./helpers"

/**
 * In-app notification coverage (SRS F-NOTIF-01/02/03/04).
 *
 * - F-NOTIF-01/02/03: with the patient and doctor dashboards open, booking,
 *   rescheduling, confirming, and cancelling an appointment updates both
 *   bells over the live socket within the 5-second notification target and
 *   well below the 30-second polling fallback. The doctor receives the
 *   booking/reschedule/cancellation notices; the patient receives the
 *   booking/confirmation notices.
 * - Notification history and read state persist across reloads; clicking an
 *   item marks it read and follows its in-app link; "Mark all read" clears
 *   the remaining unread count.
 * - F-NOTIF-04: disabling "Appointment Confirmations" in the settings UI
 *   persists across reloads and suppresses new booking notifications for the
 *   patient, while re-enabling it restores delivery.
 *
 * Every run uses its own far-future appointment slots (away from the ranges
 * used by other specs), clears unread rows before and after, and restores the
 * patient's original notification preferences. The seeded appointment is
 * never touched.
 */

const BASE_URL = process.env.WEB_URL || "http://localhost:3000"
const NOTIFY_TIMEOUT = 5_000
const NOTIFICATION_TRIGGER = /^Notifications(?:, .* unread)?$/

type NotificationItem = {
  id: string
  title: string
  body: string | null
  url: string | null
  isRead: boolean
}

type NotificationList = {
  items: NotificationItem[]
  total: number
  limit: number
  offset: number
}

type NotificationPreferences = {
  appointmentReminder: boolean
  appointmentConfirmation: boolean
  appointmentCancelled: boolean
  newMessage: boolean
  scheduleUpdated: boolean
  system: boolean
  pushEnabled: boolean
}

type AppointmentRecord = {
  id: string
  status: string
}

function preferencePayload(preferences: NotificationPreferences) {
  return {
    appointmentReminder: preferences.appointmentReminder,
    appointmentConfirmation: preferences.appointmentConfirmation,
    appointmentCancelled: preferences.appointmentCancelled,
    newMessage: preferences.newMessage,
    scheduleUpdated: preferences.scheduleUpdated,
    system: preferences.system,
    pushEnabled: preferences.pushEnabled,
  }
}

function notificationTrigger(page: Page): Locator {
  return page.getByRole("button", { name: NOTIFICATION_TRIGGER })
}

function waitForSocketHandshake(page: Page) {
  return page.waitForResponse(
    (response) =>
      response.url().includes("/socket.io/") && response.status() === 200,
    { timeout: 15_000 },
  )
}

async function newSession(browser: Browser) {
  const context = await browser.newContext({ baseURL: BASE_URL })
  const page = await context.newPage()
  return { context, page }
}

async function loginWithNotificationSocket(
  page: Page,
  role: "patient" | "doctor",
) {
  const handshake = waitForSocketHandshake(page).catch(() => null)
  await loginAs(page, role)
  const response = await handshake
  if (!response) {
    throw new Error(`No Socket.IO handshake observed for ${role}`)
  }
  // The namespace connection packet follows the Engine.IO handshake; give
  // the server a beat to authenticate the session and join the user room.
  await page.waitForTimeout(250)
}

async function reloadWithNotificationSocket(page: Page) {
  const handshake = waitForSocketHandshake(page).catch(() => null)
  await page.reload()
  const response = await handshake
  if (!response) {
    throw new Error(
      `No Socket.IO handshake observed after reload: ${page.url()}`,
    )
  }
  await page.waitForTimeout(250)
}

async function markAllRead(page: Page) {
  // Even a no-input tRPC mutation requires a JSON content-type header.
  await trpcPost(page.request, "notifications.markAllRead", {})
}

async function listNotifications(page: Page) {
  return trpcGet<NotificationList>(page.request, "notifications.list", {})
}

async function getPreferences(page: Page) {
  return trpcGet<NotificationPreferences>(
    page.request,
    "notifications.preferences",
  )
}

async function expectUnread(
  page: Page,
  count: number,
  timeout = NOTIFY_TIMEOUT,
) {
  const label = count > 9 ? "9+" : String(count)
  const name = count > 0 ? `Notifications, ${label} unread` : "Notifications"
  await expect(notificationTrigger(page)).toHaveAttribute("aria-label", name, {
    timeout,
  })
}

async function openNotificationBell(page: Page) {
  await notificationTrigger(page).click()
  await expect(page.getByRole("menuitem").first()).toBeVisible({
    timeout: 5_000,
  })
}

async function closeNotificationBell(page: Page) {
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menuitem")).toHaveCount(0, { timeout: 5_000 })
}

async function bookAppointment(
  request: APIRequestContext,
  doctorId: string,
  slot: BookableSlot,
  reason: string,
): Promise<AppointmentRecord> {
  return trpcPost<AppointmentRecord>(request, "appointments.create", {
    doctorId,
    scheduleId: slot.scheduleId,
    startTime: slot.startTime,
    endTime: slot.endTime,
    reason,
    type: "VIDEO",
    consultationDataSharingConsent: {
      granted: true,
      version: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
    },
    remoteConsultationConsent: {
      granted: true,
      version: REMOTE_CONSULTATION_NOTICE_VERSION,
    },
  })
}

async function resolveDoctor(
  request: APIRequestContext,
): Promise<{ id: string }> {
  const doctors = await trpcGet<Array<{ id: string }>>(
    request,
    "doctors.list",
    {},
  )
  const doctor = doctors[0]
  if (!doctor) throw new Error("the seed provides an approved doctor")
  return doctor
}

async function openNotificationSettings(page: Page) {
  await page.goto("/patient/settings/notifications")
  await expect(
    page.getByText("Notification Preferences", { exact: true }).first(),
  ).toBeVisible({ timeout: 15_000 })
}

async function clearNotificationsForRole(
  browser: Browser,
  role: "patient" | "doctor",
): Promise<void> {
  const { context, page } = await newSession(browser)
  try {
    await loginAs(page, role)
    await markAllRead(page)
  } catch {
    // Cleanup failures must not mask the test result.
  } finally {
    await context.close()
  }
}

async function restorePreferences(
  browser: Browser,
  preferences: ReturnType<typeof preferencePayload>,
): Promise<void> {
  const { context, page } = await newSession(browser)
  try {
    await loginAs(page, "patient")
    await trpcPost(page.request, "notifications.updatePreferences", preferences)
  } catch {
    // Cleanup failures must not mask the test result.
  } finally {
    await context.close()
  }
}

test.describe("Notifications real-time delivery, read state, and preferences", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 })

  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const appointmentIds: string[] = []
  let originalPreferences: ReturnType<typeof preferencePayload> | null = null

  test.afterAll(async ({ browser }) => {
    for (const appointmentId of appointmentIds) {
      await cancelAppointmentAsPatient(browser, appointmentId)
    }
    await clearNotificationsForRole(browser, "patient")
    await clearNotificationsForRole(browser, "doctor")
    if (originalPreferences) {
      await restorePreferences(browser, originalPreferences)
    }
  })

  test("1 - booking, reschedule, status update, and cancellation notify in real time", async ({
    browser,
  }) => {
    const patientSession = await newSession(browser)
    const doctorSession = await newSession(browser)
    try {
      const { page: patientPage } = patientSession
      const { page: doctorPage } = doctorSession

      await Promise.all([
        loginWithNotificationSocket(patientPage, "patient"),
        loginWithNotificationSocket(doctorPage, "doctor"),
      ])
      await Promise.all([markAllRead(patientPage), markAllRead(doctorPage)])
      await Promise.all([
        reloadWithNotificationSocket(patientPage),
        reloadWithNotificationSocket(doctorPage),
      ])
      await Promise.all([
        expectUnread(patientPage, 0),
        expectUnread(doctorPage, 0),
      ])

      const doctor = await resolveDoctor(patientPage.request)
      // Far-future ranges keep this fixture clear of the slots used by the
      // appointment, consent, clinical-document, and charting specs.
      const slot = await findFutureSlot(patientPage.request, doctor.id, 65, 80)
      const appointment = await bookAppointment(
        patientPage.request,
        doctor.id,
        slot,
        `E2E notifications realtime ${runId}`,
      )
      appointmentIds.push(appointment.id)
      expect(appointment.status).toBe("BOOKED")

      // Both bells are closed; each must update from the socket event inside
      // the 5-second target (well before the 30-second polling fallback).
      await Promise.all([
        expectUnread(patientPage, 1, NOTIFY_TIMEOUT),
        expectUnread(doctorPage, 1, NOTIFY_TIMEOUT),
      ])

      const patientAfterBooking = await listNotifications(patientPage)
      expect(patientAfterBooking.items[0]).toMatchObject({
        title: "Appointment Booked Successfully",
        url: `/patient/appointments/${appointment.id}`,
        isRead: false,
      })
      expect(patientAfterBooking.items[0]?.body).toContain(
        formatPHTFull(slot.startTime),
      )

      const doctorAfterBooking = await listNotifications(doctorPage)
      expect(doctorAfterBooking.items[0]).toMatchObject({
        title: "New Appointment Booked",
        url: `/doctor/consultations/${appointment.id}`,
        isRead: false,
      })
      expect(doctorAfterBooking.items[0]?.body).toContain("Alice Johnson")

      await openNotificationBell(doctorPage)
      await expect(doctorPage.getByRole("menuitem").first()).toContainText(
        "New Appointment Booked",
      )
      await closeNotificationBell(doctorPage)

      // Reschedule -> the doctor's "updated appointment" notification.
      const target = await findFutureSlot(
        patientPage.request,
        doctor.id,
        85,
        100,
      )
      await trpcPost(patientPage.request, "appointments.reschedule", {
        id: appointment.id,
        startTime: target.startTime,
        endTime: target.endTime,
      })
      await expectUnread(doctorPage, 2, NOTIFY_TIMEOUT)

      const doctorAfterReschedule = await listNotifications(doctorPage)
      expect(doctorAfterReschedule.items[0]).toMatchObject({
        title: "Appointment Rescheduled",
        isRead: false,
      })
      expect(doctorAfterReschedule.items[0]?.body).toContain(
        formatPHTFull(target.startTime),
      )

      // Doctor confirms -> the patient gets the updated-status notification.
      await trpcPost(doctorPage.request, "appointments.updateStatus", {
        id: appointment.id,
        status: "CONFIRMED",
      })
      await expectUnread(patientPage, 2, NOTIFY_TIMEOUT)

      const patientAfterConfirm = await listNotifications(patientPage)
      expect(patientAfterConfirm.items[0]).toMatchObject({
        title: "Appointment Confirmed",
        isRead: false,
      })
      expect(patientAfterConfirm.items[0]?.body).toContain(
        formatPHTFull(target.startTime),
      )

      // Patient cancels -> the doctor is notified in real time.
      await trpcPost(patientPage.request, "appointments.cancel", {
        id: appointment.id,
      })
      await expectUnread(doctorPage, 3, NOTIFY_TIMEOUT)

      const doctorAfterCancel = await listNotifications(doctorPage)
      expect(doctorAfterCancel.items[0]).toMatchObject({
        title: "Appointment Cancelled by Patient",
        isRead: false,
      })
      expect(doctorAfterCancel.items[0]?.body).toContain(
        formatPHTFull(target.startTime),
      )

      await openNotificationBell(doctorPage)
      await expect(doctorPage.getByRole("menuitem").first()).toContainText(
        "Appointment Cancelled by Patient",
      )
      await closeNotificationBell(doctorPage)
    } finally {
      await patientSession.context.close()
      await doctorSession.context.close()
    }
  })

  test("2 - history and read state persist, and item / mark-all read navigate", async ({
    browser,
  }) => {
    const patientSession = await newSession(browser)
    const doctorSession = await newSession(browser)
    try {
      const { page: patientPage } = patientSession
      const { page: doctorPage } = doctorSession

      await Promise.all([
        loginWithNotificationSocket(patientPage, "patient"),
        loginWithNotificationSocket(doctorPage, "doctor"),
      ])
      await Promise.all([markAllRead(patientPage), markAllRead(doctorPage)])
      await reloadWithNotificationSocket(patientPage)
      await expectUnread(patientPage, 0)

      const doctor = await resolveDoctor(patientPage.request)
      const slot = await findFutureSlot(patientPage.request, doctor.id, 65, 80)
      const appointment = await bookAppointment(
        patientPage.request,
        doctor.id,
        slot,
        `E2E notifications persistence ${runId}`,
      )
      appointmentIds.push(appointment.id)
      await expectUnread(patientPage, 1)

      await trpcPost(doctorPage.request, "appointments.updateStatus", {
        id: appointment.id,
        status: "CONFIRMED",
      })
      await expectUnread(patientPage, 2)

      // Reloading keeps both the history and the unread badge.
      await reloadWithNotificationSocket(patientPage)
      await expectUnread(patientPage, 2)

      await openNotificationBell(patientPage)
      const items = patientPage.getByRole("menuitem")
      await expect(items.first()).toContainText("Appointment Confirmed")
      const bookingItem = items
        .filter({ hasText: "Appointment Booked Successfully" })
        .first()
      await expect(bookingItem).toContainText(formatPHTFull(slot.startTime))
      await bookingItem.click()

      // Clicking the item marks it read and follows its stored in-app link.
      await expect(patientPage).toHaveURL(
        new RegExp(`/patient/appointments/${appointment.id}`),
        { timeout: 15_000 },
      )
      await expectUnread(patientPage, 1)

      // The read state persists after reloading the detail page, and mark-all
      // read clears the remaining unread notification.
      await reloadWithNotificationSocket(patientPage)
      await expectUnread(patientPage, 1)
      await openNotificationBell(patientPage)
      await expect(patientPage.getByRole("menuitem").first()).toContainText(
        "Appointment Confirmed",
      )
      await patientPage.getByRole("button", { name: /mark all read/i }).click()
      await expectUnread(patientPage, 0)
      await closeNotificationBell(patientPage)

      await reloadWithNotificationSocket(patientPage)
      await expectUnread(patientPage, 0)
      await openNotificationBell(patientPage)
      await expect(patientPage.getByRole("menuitem").first()).toContainText(
        "Appointment Confirmed",
      )
      const afterRead = await listNotifications(patientPage)
      expect(afterRead.items.slice(0, 2).every((item) => item.isRead)).toBe(
        true,
      )
      await closeNotificationBell(patientPage)

      // Doctor cancels -> the patient receives the cancellation in real time.
      await trpcPost(doctorPage.request, "appointments.cancel", {
        id: appointment.id,
      })
      await expectUnread(patientPage, 1, NOTIFY_TIMEOUT)
      const afterCancel = await listNotifications(patientPage)
      expect(afterCancel.items[0]).toMatchObject({
        title: "Appointment Cancelled",
        isRead: false,
      })
    } finally {
      await patientSession.context.close()
      await doctorSession.context.close()
    }
  })

  test("3 - preferences toggle, persist, and suppress disabled notifications", async ({
    browser,
  }) => {
    const session = await newSession(browser)
    try {
      const { page } = session
      await loginAs(page, "patient")
      await markAllRead(page)

      originalPreferences = preferencePayload(await getPreferences(page))
      // Deterministic start state for the specific switches under test.
      await trpcPost(page.request, "notifications.updatePreferences", {
        appointmentConfirmation: true,
        pushEnabled: true,
      })

      await openNotificationSettings(page)
      await expectUnread(page, 0)
      const confirmationSwitch = page.getByRole("switch", {
        name: "Appointment Confirmations",
      })
      const pushSwitch = page.getByRole("switch", {
        name: "Push Notifications",
      })
      await expect(confirmationSwitch).toHaveAttribute("aria-checked", "true")
      await expect(pushSwitch).toHaveAttribute("aria-checked", "true")

      // Toggle a notification type off; it survives a reload.
      await confirmationSwitch.click()
      await expect(confirmationSwitch).toHaveAttribute("aria-checked", "false")
      await expect
        .poll(async () => (await getPreferences(page)).appointmentConfirmation)
        .toBe(false)

      await openNotificationSettings(page)
      await expect(
        page.getByRole("switch", { name: "Appointment Confirmations" }),
      ).toHaveAttribute("aria-checked", "false")

      // Toggle the push channel off; it also survives a reload.
      await page.getByRole("switch", { name: "Push Notifications" }).click()
      await expect(
        page.getByRole("switch", { name: "Push Notifications" }),
      ).toHaveAttribute("aria-checked", "false")
      await expect
        .poll(async () => (await getPreferences(page)).pushEnabled)
        .toBe(false)

      await openNotificationSettings(page)
      await expect(
        page.getByRole("switch", { name: "Push Notifications" }),
      ).toHaveAttribute("aria-checked", "false")

      // Toggling each switch back on works in the other direction too.
      await page
        .getByRole("switch", { name: "Appointment Confirmations" })
        .click()
      await expect(
        page.getByRole("switch", { name: "Appointment Confirmations" }),
      ).toHaveAttribute("aria-checked", "true")
      await expect
        .poll(async () => (await getPreferences(page)).appointmentConfirmation)
        .toBe(true)
      await page.getByRole("switch", { name: "Push Notifications" }).click()
      await expect(
        page.getByRole("switch", { name: "Push Notifications" }),
      ).toHaveAttribute("aria-checked", "true")
      await expect
        .poll(async () => (await getPreferences(page)).pushEnabled)
        .toBe(true)

      await expectPageAccessible(
        page,
        "patient notification settings with toggles",
      )

      // Disable booking confirmations and verify a new booking creates no
      // notification for the patient.
      await page
        .getByRole("switch", { name: "Appointment Confirmations" })
        .click()
      await expect
        .poll(async () => (await getPreferences(page)).appointmentConfirmation)
        .toBe(false)

      const before = await listNotifications(page)
      const knownIds = new Set(before.items.map((item) => item.id))

      const doctor = await resolveDoctor(page.request)
      const slot = await findFutureSlot(page.request, doctor.id, 65, 80)
      const appointment = await bookAppointment(
        page.request,
        doctor.id,
        slot,
        `E2E notifications preferences ${runId}`,
      )
      appointmentIds.push(appointment.id)
      expect(appointment.id).toBeTruthy()

      // createNotification is awaited inside booking, so by response time a
      // permitted notification would already exist. A short grace window also
      // catches any delayed socket-driven refresh.
      await page.waitForTimeout(500)
      const after = await listNotifications(page)
      const unexpected = after.items.filter((item) => !knownIds.has(item.id))
      expect(unexpected).toEqual([])
      await expectUnread(page, 0, 2_000)

      // Re-enabling the type restores the preference for later runs.
      await page
        .getByRole("switch", { name: "Appointment Confirmations" })
        .click()
      await expect(
        page.getByRole("switch", { name: "Appointment Confirmations" }),
      ).toHaveAttribute("aria-checked", "true")
      await expect
        .poll(async () => (await getPreferences(page)).appointmentConfirmation)
        .toBe(true)
    } finally {
      await session.context.close()
    }
  })
})
