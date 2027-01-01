import { expect, type Page, test } from "@playwright/test"
import {
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import { expectPageAccessible, settle } from "./a11y"
import {
  type BookableSlot,
  loginAs,
  phtDateAfter,
  trpcGet,
  trpcPost,
} from "./helpers"

/**
 * Doctor weekly availability and time-off blocking (SRS F-APPT-01/02).
 *
 * Self-contained fixture:
 *  - the doctor changes the slot duration and enables a far-future Saturday
 *    Shift through the schedule UI; the saved schedule regenerates hourly
 *    slots and leaves the other days intact;
 *  - the patient sees exactly those generated slots in the booking dialog;
 *  - the doctor adds a partial-day time-off block through the UI; the blocked
 *    slot disappears from patient availability and direct booking is rejected
 *    with a conflict;
 *  - removing the block reopens the slot.
 *
 * The original schedule is restored in `afterAll` (and after a successful
 * run), and any time-off blocks created by this run are deleted so repeated
 * runs do not accumulate state or mutate other specs' slots.
 */

type DayKey =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday"

type DoctorSchedule = Record<DayKey, string> & {
  id: string
  doctorId: string
  slotDuration: number
}

type TimeOff = {
  id: string
  startDate: unknown
  endDate: unknown
  reason?: string | null
}

type MyAvailability = DoctorSchedule & {
  timeOffs: TimeOff[]
}

type TrpcErrorBody = {
  error?: {
    message?: string
    data?: {
      code?: string
      httpStatus?: number
    }
  }
}

function schedulePayload(schedule: DoctorSchedule) {
  return {
    monday: schedule.monday,
    tuesday: schedule.tuesday,
    wednesday: schedule.wednesday,
    thursday: schedule.thursday,
    friday: schedule.friday,
    saturday: schedule.saturday,
    sunday: schedule.sunday,
    slotDuration: schedule.slotDuration,
  }
}

function toIso(value: unknown): string {
  if (typeof value === "string") return value
  if (value && typeof value === "object") {
    const tagged = (value as Record<string, unknown>)["$telehealth.date"]
    if (typeof tagged === "string") return tagged
  }
  throw new Error(`Expected an ISO timestamp, got ${JSON.stringify(value)}`)
}

function phtInstant(date: string, time: string): string {
  return new Date(`${date}T${time}:00+08:00`).toISOString()
}

/** Slots generated for the Saturday fixture: 10:00-14:00 PHT every 60m. */
function expectedSaturdaySlotStarts(date: string): string[] {
  return ["10:00", "11:00", "12:00", "13:00"].map((time) =>
    phtInstant(date, time),
  )
}

function phtTimePattern(iso: string): RegExp {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(new Date(iso))
  const hour = parts.find((part) => part.type === "hour")?.value
  const minute = parts.find((part) => part.type === "minute")?.value
  const period = parts.find((part) => part.type === "dayPeriod")?.value
  if (!hour || !minute || !period) {
    throw new Error(`Could not format the PHT time for ${iso}`)
  }
  return new RegExp(`${hour}:${minute}[\\s\\u202f]*${period}`, "i")
}

const SLOT_BUTTON_NAME = /\d{1,2}:\d{2}[\s\u202f]*[ap]m/i

/**
 * Choose a far-future PHT Saturday that no existing time-off block covers.
 * Keeping it well beyond the other specs' 3-60 day windows avoids collisions.
 */
function chooseTargetSaturday(timeOffs: TimeOff[]): string {
  for (let offset = 70; offset <= 120; offset++) {
    const date = phtDateAfter(offset)
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
    if (weekday !== 6) continue

    const dayStart = Date.parse(`${date}T00:00:00+08:00`)
    const dayEnd = Date.parse(`${date}T23:59:59.999+08:00`)
    const overlaps = timeOffs.some((entry) => {
      const start = Date.parse(toIso(entry.startDate))
      const end = Date.parse(toIso(entry.endDate))
      return start < dayEnd && end > dayStart
    })
    if (!overlaps) return date
  }
  throw new Error("Could not find a free future Saturday in PHT")
}

/**
 * The DateTimePicker reads and writes local wall-clock strings while the app
 * stores UTC and displays PHT. Convert the desired PHT instant into the local
 * `YYYY-MM-DD` / `HH:mm` values the picker expects.
 */
function localPickerValue(iso: string) {
  const date = new Date(iso)
  const pad = (value: number) => String(value).padStart(2, "0")
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  }
}

async function chooseCalendarDate(page: Page, targetDate: string) {
  const day = page.locator(
    `[data-slot="calendar-day"][data-value="${targetDate}"]:not([data-outside])`,
  )
  for (let attempt = 0; attempt < 24; attempt++) {
    if ((await day.count()) > 0) break
    await page.getByRole("button", { name: "Next month" }).click()
    await page.waitForTimeout(100)
  }
  await expect(day).toBeVisible()
  await expect(day).not.toHaveAttribute("data-disabled", "")
  await day.click()
}

async function pickDateTime(
  page: Page,
  triggerId: string,
  local: { date: string; time: string },
) {
  await page.locator(`#${triggerId}`).click()
  const popover = page.locator('[data-slot="popover-content"]:visible')
  await expect(popover).toBeVisible()

  const day = popover.locator(
    `[data-slot="calendar-day"][data-value="${local.date}"]:not([data-outside])`,
  )
  for (let attempt = 0; attempt < 24; attempt++) {
    if ((await day.count()) > 0) break
    await popover.getByRole("button", { name: "Next month" }).click()
    await page.waitForTimeout(100)
  }
  await expect(day).toBeVisible()
  await expect(day).not.toHaveAttribute("data-disabled", "")
  await day.click()

  const timeInput = popover.locator('input[type="time"]')
  await expect(timeInput).toBeEnabled()
  await timeInput.fill(local.time)
  await page.getByText("Block Time-Off", { exact: true }).first().click()
  await expect(popover).toHaveCount(0)
}

async function openPatientBookingCalendar(page: Page, targetDate: string) {
  await page.goto("/patient/appointments/book")
  const bookButton = page.getByRole("button", { name: /book consult/i }).first()
  await expect(bookButton).toBeVisible({ timeout: 15_000 })
  await bookButton.click()

  const dialog = page.getByRole("dialog")
  await expect(
    dialog.getByRole("heading", { name: /schedule appointment/i }),
  ).toBeVisible()

  await dialog.locator("#booking-date").click()
  await chooseCalendarDate(page, targetDate)
  return dialog
}

function consents() {
  return {
    consultationDataSharingConsent: {
      granted: true,
      version: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
    },
    remoteConsultationConsent: {
      granted: true,
      version: REMOTE_CONSULTATION_NOTICE_VERSION,
    },
  }
}

test.describe("Doctor availability and time-off", () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 })

  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const timeOffReason = `E2E time-off ${runId}`

  let doctorId = ""
  let scheduleId = ""
  let targetDate = ""
  let originalSchedule: DoctorSchedule | null = null
  let scheduleRestoreNeeded = false
  let timeOffId = ""

  const blockedStartIso = () => phtInstant(targetDate, "11:00")
  const blockedEndIso = () => phtInstant(targetDate, "12:00")

  async function cleanupDoctorState(page: Page) {
    try {
      if (scheduleRestoreNeeded && originalSchedule) {
        await trpcPost(
          page.request,
          "availability.setAvailability",
          schedulePayload(originalSchedule),
        )
        scheduleRestoreNeeded = false
      }
      const timeOffs = await trpcGet<TimeOff[]>(
        page.request,
        "availability.getTimeOff",
      )
      for (const entry of timeOffs) {
        if (entry.id === timeOffId || entry.reason === timeOffReason) {
          try {
            await trpcPost(page.request, "availability.deleteTimeOff", {
              id: entry.id,
            })
          } catch {
            // Already removed by the test; cleanup is best-effort.
          }
        }
      }
    } catch {
      // Cleanup failures must not mask the test result.
    }
  }

  test.afterAll(async ({ browser }) => {
    if (!scheduleRestoreNeeded && !timeOffId) return

    const baseURL = process.env.WEB_URL || "http://localhost:3000"
    const context = await browser.newContext({ baseURL })
    const page = await context.newPage()
    try {
      await loginAs(page, "doctor")
      await cleanupDoctorState(page)
    } catch {
      // Login/network failures during cleanup must not mask test results.
    } finally {
      await context.close()
    }
  })

  test("1 - doctor saves slot duration and a new weekly shift in the UI", async ({
    page,
  }) => {
    await loginAs(page, "doctor")

    const original = await trpcGet<MyAvailability>(
      page.request,
      "availability.getMyAvailability",
    )
    originalSchedule = original
    doctorId = original.doctorId
    scheduleId = original.id
    targetDate = chooseTargetSaturday(original.timeOffs ?? [])

    await page.goto("/doctor/schedule")
    await expect(
      page.getByText("Availability & Schedule Manager").first(),
    ).toBeVisible({ timeout: 15_000 })

    await page.locator("#slot-duration").click()
    await page.getByRole("option", { name: "60 Minutes" }).click()

    const saturdaySwitch = page.locator("#toggle-saturday")
    await expect(saturdaySwitch).toHaveAttribute("aria-checked", "false")
    await saturdaySwitch.click()
    await expect(saturdaySwitch).toHaveAttribute("aria-checked", "true")

    await page.locator("#start-saturday").fill("10:00")
    await page.locator("#end-saturday").fill("14:00")

    scheduleRestoreNeeded = true
    await page.getByRole("button", { name: /save weekly schedule/i }).click()
    await expect(
      page.getByText("Availability schedule successfully saved!").first(),
    ).toBeVisible({ timeout: 15_000 })

    await settle(page)
    await expectPageAccessible(page, "doctor availability schedule")

    const saved = await trpcGet<DoctorSchedule>(
      page.request,
      "availability.getSchedule",
      { doctorId },
    )
    expect(schedulePayload(saved)).toEqual({
      ...schedulePayload(original),
      saturday: '["10:00-14:00"]',
      slotDuration: 60,
    })
  })

  test("2 - patient sees exactly the generated hourly slots", async ({
    page,
  }) => {
    if (!originalSchedule) throw new Error("the schedule was not saved")
    await loginAs(page, "patient")

    const slots = await trpcGet<BookableSlot[]>(
      page.request,
      "availability.getAvailableSlots",
      { doctorId, date: targetDate },
    )
    expect(slots.map((slot) => slot.startTime)).toEqual(
      expectedSaturdaySlotStarts(targetDate),
    )
    for (const slot of slots) {
      expect(Date.parse(slot.endTime) - Date.parse(slot.startTime)).toBe(
        60 * 60_000,
      )
    }

    const dialog = await openPatientBookingCalendar(page, targetDate)
    await expect(
      dialog.getByRole("button", { name: SLOT_BUTTON_NAME }),
    ).toHaveCount(4, { timeout: 15_000 })
    for (const start of expectedSaturdaySlotStarts(targetDate)) {
      await expect(
        dialog.getByRole("button", { name: phtTimePattern(start) }),
      ).toBeVisible()
    }
  })

  test("3 - doctor blocks time off; patient slot disappears and booking is rejected", async ({
    browser,
    page,
  }) => {
    if (!targetDate) throw new Error("the target Saturday was not selected")
    await loginAs(page, "doctor")
    await page.goto("/doctor/schedule")
    await expect(
      page.getByText("Availability & Schedule Manager").first(),
    ).toBeVisible({ timeout: 15_000 })

    const startIso = blockedStartIso()
    const endIso = blockedEndIso()
    await pickDateTime(page, "to-start", localPickerValue(startIso))
    await pickDateTime(page, "to-end", localPickerValue(endIso))
    await page.locator("#to-reason").fill(timeOffReason)

    await page.getByRole("button", { name: /add time block/i }).click()
    await expect(
      page.getByText("Time block registered successfully!").first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(timeOffReason).first()).toBeVisible()

    const timeOffs = await trpcGet<TimeOff[]>(
      page.request,
      "availability.getTimeOff",
    )
    const created = timeOffs.find((entry) => entry.reason === timeOffReason)
    expect(created).toBeTruthy()
    timeOffId = created?.id ?? ""
    expect(toIso(created?.startDate)).toBe(startIso)
    expect(toIso(created?.endDate)).toBe(endIso)

    await settle(page)
    await expectPageAccessible(page, "doctor schedule with a time-off block")

    const baseURL = process.env.WEB_URL || "http://localhost:3000"
    const patientContext = await browser.newContext({ baseURL })
    const patientPage = await patientContext.newPage()
    try {
      await loginAs(patientPage, "patient")
      const slots = await trpcGet<BookableSlot[]>(
        patientPage.request,
        "availability.getAvailableSlots",
        { doctorId, date: targetDate },
      )
      const remainingStarts = expectedSaturdaySlotStarts(targetDate).filter(
        (start) => start !== startIso,
      )
      expect(slots.map((slot) => slot.startTime)).toEqual(remainingStarts)

      const dialog = await openPatientBookingCalendar(patientPage, targetDate)
      await expect(
        dialog.getByRole("button", { name: SLOT_BUTTON_NAME }),
      ).toHaveCount(3, { timeout: 15_000 })
      await expect(
        dialog.getByRole("button", { name: phtTimePattern(startIso) }),
      ).toHaveCount(0)

      const blockedBooking = await patientPage.request.post(
        "/api/trpc/appointments.create",
        {
          data: {
            doctorId,
            scheduleId,
            startTime: startIso,
            endTime: endIso,
            reason: `Blocked slot probe ${runId}`,
            type: "VIDEO",
            ...consents(),
          },
        },
      )
      expect(blockedBooking.status()).toBe(409)
      const blockedBody = (await blockedBooking.json()) as TrpcErrorBody
      expect(blockedBody.error?.data?.code).toBe("CONFLICT")
      expect(blockedBody.error?.message).toMatch(
        /unavailable during the selected time window/i,
      )
    } finally {
      await patientContext.close()
    }
  })

  test("4 - doctor removes the time-off block and restores the schedule", async ({
    page,
  }) => {
    if (!timeOffId) throw new Error("the time-off block was not created")
    await loginAs(page, "doctor")
    await page.goto("/doctor/schedule")
    await expect(
      page.getByText("Availability & Schedule Manager").first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(timeOffReason).first()).toBeVisible()

    await page
      .getByRole("button", { name: `Remove time-off block: ${timeOffReason}` })
      .click()
    const dialog = page.getByRole("dialog", {
      name: /remove time block/i,
    })
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: /yes, remove/i }).click()

    await expect(
      page.getByText("Time block removed successfully!").first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(timeOffReason)).toHaveCount(0)

    const timeOffs = await trpcGet<TimeOff[]>(
      page.request,
      "availability.getTimeOff",
    )
    expect(timeOffs.some((entry) => entry.id === timeOffId)).toBe(false)
    timeOffId = ""

    const slots = await trpcGet<BookableSlot[]>(
      page.request,
      "availability.getAvailableSlots",
      { doctorId, date: targetDate },
    )
    expect(slots.map((slot) => slot.startTime)).toEqual(
      expectedSaturdaySlotStarts(targetDate),
    )

    if (!originalSchedule) throw new Error("the original schedule is missing")
    await trpcPost(
      page.request,
      "availability.setAvailability",
      schedulePayload(originalSchedule),
    )
    scheduleRestoreNeeded = false

    const restored = await trpcGet<DoctorSchedule>(
      page.request,
      "availability.getSchedule",
      { doctorId },
    )
    expect(schedulePayload(restored)).toEqual(schedulePayload(originalSchedule))
  })
})
