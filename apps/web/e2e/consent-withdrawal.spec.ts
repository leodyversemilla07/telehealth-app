import { expect, test } from "@playwright/test"
import { loginAs } from "./helpers"

/**
 * Consent withdrawal and consent-history export (SRS F-APPT-11/12).
 *
 * The spec books its own appointment through the tRPC API (the browser
 * context shares the session cookie), withdraws the consent in the UI and
 * checks that the appointment was cancelled. The seeded appointment stays
 * untouched so the other specs can use it.
 */

const NOTICE_VERSION = "1.0"
const REMOTE_NOTICE_VERSION = "1.0"

type TrpcResponse<T> = {
  result?: { data?: T }
  error?: { message?: string }
}

/** Next weekday (PHT) so the seeded Mon-Fri availability applies. */
function nextWeekday(): string {
  const now = new Date()
  const day = now.getUTCDay()
  const offset = day === 0 ? 2 : day === 6 ? 3 : 1
  const target = new Date(now)
  target.setUTCDate(target.getUTCDate() + offset)
  return target.toISOString().slice(0, 10)
}

async function trpcGet<T>(
  request: import("@playwright/test").APIRequestContext,
  path: string,
  input?: unknown,
): Promise<T> {
  // The API uses a custom Date transformer, so the input is the raw
  // serialized object (not the superjson "json" envelope).
  const query =
    input === undefined
      ? ""
      : `?input=${encodeURIComponent(JSON.stringify(input))}`
  // A relative path keeps Playwright's baseURL (the web tier) in play — the
  // web app proxies /api/* to the API.
  const response = await request.get(`/api/trpc/${path}${query}`)
  const body = (await response.json()) as TrpcResponse<T>
  if (!response.ok() || body.error) {
    throw new Error(
      `${path} failed (${response.status()}): ${body.error?.message ?? "unknown error"}`,
    )
  }
  return body.result?.data as T
}

async function trpcPost<T>(
  request: import("@playwright/test").APIRequestContext,
  path: string,
  input: unknown,
): Promise<T> {
  const response = await request.post(`/api/trpc/${path}`, { data: input })
  const body = (await response.json()) as TrpcResponse<T>
  if (!response.ok() || body.error) {
    throw new Error(
      `${path} failed (${response.status()}): ${body.error?.message ?? "unknown error"}`,
    )
  }
  return body.result?.data as T
}

test.describe("Consent withdrawal and export", () => {
  test.describe.configure({ mode: "serial" })

  let appointmentId = ""

  test("1 - the patient books an appointment for the withdrawal test", async ({
    page,
  }) => {
    await loginAs(page, "patient")

    const doctors = await trpcGet<
      Array<{ id: string; user: { name: string } }>
    >(page.request, "doctors.list", {})
    const doctor = doctors[0]
    if (!doctor) throw new Error("the seed provides an approved doctor")

    const slots = await trpcGet<
      Array<{ startTime: string; endTime: string; scheduleId: string }>
    >(page.request, "availability.getAvailableSlots", {
      doctorId: doctor.id,
      date: nextWeekday(),
    })
    const slot = slots[0]
    if (!slot) {
      throw new Error("the seed provides availability on weekdays")
    }

    const appointment = await trpcPost<{ id: string }>(
      page.request,
      "appointments.create",
      {
        doctorId: doctor.id,
        scheduleId: slot.scheduleId,
        startTime: slot.startTime,
        endTime: slot.endTime,
        reason: "Consent withdrawal test",
        type: "VIDEO",
        consultationDataSharingConsent: {
          granted: true,
          version: NOTICE_VERSION,
        },
        remoteConsultationConsent: {
          granted: true,
          version: REMOTE_NOTICE_VERSION,
        },
      },
    )

    appointmentId = appointment.id
    expect(appointmentId).toBeTruthy()
  })

  test("2 - the patient withdraws the consent in the appointment page", async ({
    page,
  }) => {
    await loginAs(page, "patient")

    await page.goto(`/patient/appointments/${appointmentId}`)
    await expect(page.getByRole("main")).toBeVisible()

    await page
      .getByRole("button", { name: /withdraw consent/i })
      .click({ timeout: 15_000 })

    const dialog = page.getByRole("dialog")
    await expect(
      page.getByRole("heading", { name: /withdraw data-sharing consent/i }),
    ).toBeVisible()
    // Scope the confirm button to the dialog — the page button has the same
    // label.
    await dialog.getByRole("button", { name: /withdraw consent/i }).click()

    // The appointment is cancelled together with the consent.
    await expect(page.getByText(/consent withdrawn/i).first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText(/cancelled/i).first()).toBeVisible({
      timeout: 15_000,
    })
  })

  test("3 - the revocation is visible in the consent history", async ({
    page,
  }) => {
    await loginAs(page, "patient")

    await page.goto("/patient/settings/privacy")
    await expect(page.getByRole("main")).toBeVisible()

    await expect(page.getByText(/consent history/i).first()).toBeVisible({
      timeout: 15_000,
    })
    // The revoked entry shows up as "Revoked" in the history.
    await expect(page.getByText(/revoked/i).first()).toBeVisible({
      timeout: 15_000,
    })
  })

  test("4 - the patient can export the consent history", async ({ page }) => {
    await loginAs(page, "patient")

    await page.goto("/patient/settings/privacy")
    await expect(page.getByRole("main")).toBeVisible()

    const downloadPromise = page.waitForEvent("download", {
      timeout: 20_000,
    })
    await page.getByRole("button", { name: /export json/i }).click()

    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^consent-history-.*\.json$/)
  })
})
