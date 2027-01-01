import {
  type APIRequestContext,
  type APIResponse,
  expect,
  type Page,
  test,
} from "@playwright/test"
import {
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import { expectPageAccessible, settle } from "./a11y"
import {
  type BookableSlot,
  cancelAppointmentAsPatient,
  findFutureSlot,
  loginAs,
  loginAsOtherPatient,
  phtDateAfter,
  trpcGet,
  trpcPost,
} from "./helpers"

/**
 * Appointment rescheduling and patient notice-window enforcement.
 *
 * Covers F-APPT-05/06 with a self-contained fixture:
 *  - the patient books a far-future appointment and reschedules it through
 *    the detail-page dialog; the old slot is released and the new one held;
 *  - another patient cannot reschedule or cancel it;
 *  - an appointment inside the 24-hour window rejects both cancellation and
 *    rescheduling with the CANCELLATION_WINDOW domain error.
 *
 * The near-term fixture requires a slot inside the next 24 hours. The seeded
 * doctor works Mon-Fri 09:00-17:00 PHT, so test 4 temporarily expands the
 * doctor's schedule to 24/7 through the doctor tRPC API, books the in-window
 * slot, and restores the exact original schedule. Cleanup cancels both
 * fixtures in `afterAll` (the in-window one with the doctor's privileges,
 * because a patient cannot cancel it) and restores the schedule if a failure
 * interrupted the in-test restore.
 */

type AppointmentRecord = {
  id: string
  status: string
  startTime: unknown
  endTime: unknown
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

const DAY_KEYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const

type DayKey = (typeof DAY_KEYS)[number]

type DoctorSchedule = Record<DayKey, string> & {
  doctorId: string
  slotDuration: number
}

const FULL_DAY = '["00:00-24:00"]'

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

/**
 * tRPC's shared date transformer serializes Date values as
 * `{ "$telehealth.date": iso }` on the wire. The raw Playwright request
 * helpers do not deserialize them, so normalize either form here.
 */
function toIso(value: unknown): string {
  if (typeof value === "string") return value
  if (value && typeof value === "object") {
    const tagged = (value as Record<string, unknown>)["$telehealth.date"]
    if (typeof tagged === "string") return tagged
  }
  throw new Error(`Expected an ISO timestamp, got ${JSON.stringify(value)}`)
}

function phtDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso))
}

function phtLongDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(iso))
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
  // Chrome may separate the time and AM/PM with a narrow no-break space.
  return new RegExp(`${hour}:${minute}[\\s\\u202f]*${period}`, "i")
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
    ...consents(),
  })
}

/**
 * Find a slot strictly inside the next 24 hours (and not so close that the
 * test could race its start). Requires the expanded 24/7 schedule to be
 * active; skips slots whose end crosses PHT midnight to keep the fixture
 * unambiguous.
 */
async function findInWindowSlot(
  request: APIRequestContext,
  doctorId: string,
): Promise<BookableSlot> {
  const now = Date.now()
  const earliest = now + 30 * 60_000
  const latest = now + 23 * 60 * 60_000

  for (const offset of [0, 1]) {
    const date = phtDateAfter(offset)
    const slots = await trpcGet<BookableSlot[]>(
      request,
      "availability.getAvailableSlots",
      { doctorId, date },
    )
    const slot = slots.find((candidate) => {
      const start = Date.parse(candidate.startTime)
      return (
        start >= earliest &&
        start <= latest &&
        phtDate(candidate.startTime) === phtDate(candidate.endTime)
      )
    })
    if (slot) return slot
  }

  throw new Error("No available slot found inside the next 24 hours")
}

async function chooseRescheduleSlot(page: Page, slot: BookableSlot) {
  const dialog = page.getByRole("dialog", {
    name: /reschedule appointment/i,
  })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText(/select a new date/i).first()).toBeVisible()

  await page.locator("#reschedule-date").click()
  const targetDate = phtDate(slot.startTime)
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

  const slotButton = dialog.getByRole("button", {
    name: phtTimePattern(slot.startTime),
  })
  await expect(slotButton).toBeVisible({ timeout: 15_000 })
  await slotButton.click()
}

async function expectCancellationWindowError(
  response: APIResponse,
  action: "Cancellations" | "Reschedules",
) {
  expect(response.status()).toBe(400)
  const body = (await response.json()) as TrpcErrorBody
  expect(body.error?.data).toMatchObject({
    code: "CANCELLATION_WINDOW",
    httpStatus: 400,
  })
  expect(body.error?.message).toMatch(
    new RegExp(`${action} are only allowed at least 24 hours`, "i"),
  )
}

test.describe("Appointment rescheduling and cancellation window", () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 })

  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const originalReason = `E2E reschedule source ${runId}`
  const windowReason = `E2E notice window ${runId}`

  let doctorId = ""
  let appointmentId = ""
  let originalSlot: BookableSlot | null = null
  let rescheduledSlot: BookableSlot | null = null
  let inWindowAppointmentId = ""
  let inWindowSlot: BookableSlot | null = null
  let originalSchedule: DoctorSchedule | null = null
  let scheduleRestoreNeeded = false

  test.afterAll(async ({ browser }) => {
    // Releases the far-future slot even if an earlier test failed.
    await cancelAppointmentAsPatient(browser, appointmentId)

    if (
      !(scheduleRestoreNeeded && originalSchedule) &&
      !inWindowAppointmentId
    ) {
      return
    }

    // The near-term fixture cannot be cancelled by the patient (it is inside
    // the notice window), and an interrupted test may still have the expanded
    // schedule. Do both with a fresh doctor session.
    const baseURL = process.env.WEB_URL || "http://localhost:3000"
    const context = await browser.newContext({ baseURL })
    const page = await context.newPage()
    try {
      await loginAs(page, "doctor")
      if (scheduleRestoreNeeded && originalSchedule) {
        try {
          await trpcPost(
            page.request,
            "availability.setAvailability",
            schedulePayload(originalSchedule),
          )
          scheduleRestoreNeeded = false
        } catch {
          // Best-effort cleanup; never mask the test result.
        }
      }
      if (inWindowAppointmentId) {
        try {
          await trpcPost(page.request, "appointments.cancel", {
            id: inWindowAppointmentId,
          })
        } catch {
          // Already cancelled or otherwise gone; cleanup is best-effort.
        }
      }
    } catch {
      // Login/network failures during cleanup must not mask test results.
    } finally {
      await context.close()
    }
  })

  test("1 - patient books a far-future appointment", async ({ page }) => {
    await loginAs(page, "patient")

    const doctors = await trpcGet<Array<{ id: string }>>(
      page.request,
      "doctors.list",
      {},
    )
    const doctor = doctors[0]
    if (!doctor) throw new Error("the seed provides an approved doctor")
    doctorId = doctor.id

    // Avoid the near-term slots used by other specs and the 30-60 day slots
    // used by consultation charting.
    const slot = await findFutureSlot(page.request, doctorId, 10, 24)
    originalSlot = slot
    const appointment = await bookAppointment(
      page.request,
      doctorId,
      slot,
      originalReason,
    )
    appointmentId = appointment.id
    expect(appointmentId).toBeTruthy()
    expect(appointment.status).toBe("BOOKED")
    expect(toIso(appointment.startTime)).toBe(slot.startTime)
  })

  test("2 - patient reschedules in the UI; old slot frees and new slot holds", async ({
    page,
  }) => {
    if (!originalSlot) throw new Error("the source slot was not booked")
    await loginAs(page, "patient")

    // At least 20 days out => a later calendar day than the 10-24 day source.
    const target = await findFutureSlot(page.request, doctorId, 20, 34)
    rescheduledSlot = target

    await page.goto(`/patient/appointments/${appointmentId}`)
    const main = page.getByRole("main")
    await expect(main.getByText("Appointment Details").first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(
      main.getByText(phtLongDate(originalSlot.startTime)).first(),
    ).toBeVisible()

    await page.getByRole("button", { name: /reschedule/i }).click()
    await chooseRescheduleSlot(page, target)
    // Let the selected-slot color transition finish before axe samples it.
    await settle(page)
    await expectPageAccessible(page, "patient appointment reschedule dialog")

    const dialog = page.getByRole("dialog", {
      name: /reschedule appointment/i,
    })
    await dialog.getByRole("button", { name: /confirm reschedule/i }).click()

    await expect(
      page.getByText("Appointment rescheduled successfully").first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(dialog).toHaveCount(0)

    // The detail page refetches and shows the new PHT date/time.
    await expect(
      main.getByText(phtLongDate(target.startTime)).first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(
      main.getByText(phtTimePattern(target.startTime)).first(),
    ).toBeVisible()

    const updated = await trpcGet<AppointmentRecord>(
      page.request,
      "appointments.findOne",
      { id: appointmentId },
    )
    expect(updated.status).toBe("BOOKED")
    expect(toIso(updated.startTime)).toBe(target.startTime)
    expect(toIso(updated.endTime)).toBe(target.endTime)

    // Old slot is bookable again; new slot is now held.
    const oldDateSlots = await trpcGet<BookableSlot[]>(
      page.request,
      "availability.getAvailableSlots",
      { doctorId, date: phtDate(originalSlot.startTime) },
    )
    expect(
      oldDateSlots.some((slot) => slot.startTime === originalSlot?.startTime),
    ).toBe(true)

    const newDateSlots = await trpcGet<BookableSlot[]>(
      page.request,
      "availability.getAvailableSlots",
      { doctorId, date: phtDate(target.startTime) },
    )
    expect(
      newDateSlots.some((slot) => slot.startTime === target.startTime),
    ).toBe(false)
  })

  test("3 - another patient is denied reschedule and cancel", async ({
    page,
  }) => {
    if (!rescheduledSlot) throw new Error("the appointment was not rescheduled")
    await loginAsOtherPatient(page)

    const rescheduleResponse = await page.request.post(
      "/api/trpc/appointments.reschedule",
      {
        data: {
          id: appointmentId,
          startTime: rescheduledSlot.startTime,
          endTime: rescheduledSlot.endTime,
        },
      },
    )
    expect(rescheduleResponse.status()).toBe(403)
    const rescheduleBody = (await rescheduleResponse.json()) as TrpcErrorBody
    expect(rescheduleBody.error?.message).toMatch(/not your appointment/i)
    expect(rescheduleBody.error?.data?.code).toBe("FORBIDDEN")

    const cancelResponse = await page.request.post(
      "/api/trpc/appointments.cancel",
      { data: { id: appointmentId } },
    )
    expect(cancelResponse.status()).toBe(403)
    const cancelBody = (await cancelResponse.json()) as TrpcErrorBody
    expect(cancelBody.error?.message).toMatch(/not your appointment/i)
    expect(cancelBody.error?.data?.code).toBe("FORBIDDEN")
  })

  test("4 - reschedule and cancel inside the 24-hour window are rejected", async ({
    page,
    browser,
  }) => {
    await loginAs(page, "patient")

    // The intruder's denied mutations left this run's appointment untouched.
    const beforeWindowChecks = await trpcGet<AppointmentRecord>(
      page.request,
      "appointments.findOne",
      { id: appointmentId },
    )
    expect(beforeWindowChecks.status).toBe("BOOKED")
    if (!rescheduledSlot) throw new Error("the appointment was not rescheduled")
    expect(toIso(beforeWindowChecks.startTime)).toBe(rescheduledSlot.startTime)

    const baseURL = process.env.WEB_URL || "http://localhost:3000"
    const doctorContext = await browser.newContext({ baseURL })
    const doctorPage = await doctorContext.newPage()
    let restoreError: unknown

    try {
      await loginAs(doctorPage, "doctor")
      const schedule = await trpcGet<DoctorSchedule>(
        doctorPage.request,
        "availability.getMyAvailability",
      )
      originalSchedule = schedule

      // Temporarily make every day (and every 30-minute slot) bookable so a
      // near-term slot always exists regardless of the time of day/week.
      scheduleRestoreNeeded = true
      await trpcPost(doctorPage.request, "availability.setAvailability", {
        monday: FULL_DAY,
        tuesday: FULL_DAY,
        wednesday: FULL_DAY,
        thursday: FULL_DAY,
        friday: FULL_DAY,
        saturday: FULL_DAY,
        sunday: FULL_DAY,
        slotDuration: schedule.slotDuration,
      })

      const slot = await findInWindowSlot(page.request, doctorId)
      const appointment = await bookAppointment(
        page.request,
        doctorId,
        slot,
        windowReason,
      )
      inWindowAppointmentId = appointment.id
      inWindowSlot = slot
      expect(inWindowAppointmentId).toBeTruthy()
    } finally {
      if (originalSchedule) {
        try {
          await trpcPost(
            doctorPage.request,
            "availability.setAvailability",
            schedulePayload(originalSchedule),
          )
          scheduleRestoreNeeded = false
        } catch (error) {
          restoreError = error
        }
      }
      await doctorContext.close()
    }

    if (restoreError) {
      throw new Error(
        `Failed to restore the doctor's schedule: ${restoreError}`,
      )
    }
    if (!inWindowAppointmentId || !inWindowSlot) {
      throw new Error("the in-window appointment was not created")
    }

    // The canonical schedule is back in place before the window assertions.
    const restored = await trpcGet<DoctorSchedule>(
      page.request,
      "availability.getSchedule",
      { doctorId },
    )
    expect(schedulePayload(restored)).toEqual(
      schedulePayload(originalSchedule as DoctorSchedule),
    )

    const futureTarget = await findFutureSlot(page.request, doctorId, 20, 34)

    const rescheduleResponse = await page.request.post(
      "/api/trpc/appointments.reschedule",
      {
        data: {
          id: inWindowAppointmentId,
          startTime: futureTarget.startTime,
          endTime: futureTarget.endTime,
        },
      },
    )
    await expectCancellationWindowError(rescheduleResponse, "Reschedules")

    const cancelResponse = await page.request.post(
      "/api/trpc/appointments.cancel",
      { data: { id: inWindowAppointmentId } },
    )
    await expectCancellationWindowError(cancelResponse, "Cancellations")

    // The UI also surfaces the rejection and leaves the booking active.
    await page.goto(`/patient/appointments/${inWindowAppointmentId}`)
    const main = page.getByRole("main")
    await expect(main.getByText("Appointment Details").first()).toBeVisible({
      timeout: 15_000,
    })

    await page.getByRole("button", { name: /^cancel$/i }).click()
    const cancelDialog = page.getByRole("dialog", {
      name: /cancel appointment/i,
    })
    await expect(cancelDialog).toBeVisible()
    await cancelDialog.getByRole("button", { name: /yes, cancel/i }).click()
    await expect(
      page
        .getByText(/Cancellations are only allowed at least 24 hours/i)
        .first(),
    ).toBeVisible({ timeout: 15_000 })

    await page.getByRole("button", { name: /reschedule/i }).click()
    await chooseRescheduleSlot(page, futureTarget)
    const rescheduleDialog = page.getByRole("dialog", {
      name: /reschedule appointment/i,
    })
    await rescheduleDialog
      .getByRole("button", { name: /confirm reschedule/i })
      .click()
    await expect(
      page.getByText(/Reschedules are only allowed at least 24 hours/i).first(),
    ).toBeVisible({ timeout: 15_000 })

    const active = await trpcGet<AppointmentRecord>(
      page.request,
      "appointments.findOne",
      { id: inWindowAppointmentId },
    )
    expect(active.status).toBe("BOOKED")
    expect(toIso(active.startTime)).toBe(inWindowSlot.startTime)
    expect(toIso(active.endTime)).toBe(inWindowSlot.endTime)
  })
})
