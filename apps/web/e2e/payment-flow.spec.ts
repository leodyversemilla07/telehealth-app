import { type APIRequestContext, expect, test } from "@playwright/test"
import {
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import { loginAs, trpcGet, trpcPost } from "./helpers"

/**
 * Consultation payment flow (local test provider).
 *
 * Each run books its own appointment through the tRPC API (like the consent
 * spec) instead of mutating the seeded one, so repeated local runs never
 * start with an already-paid appointment. The spec walks the whole money
 * path in the browser:
 *
 *   appointment page -> "Pay now" -> checkout page -> paid -> receipt on the
 *   appointment page
 *
 * The local test provider is the default in development/CI
 * (PAYMENTS_PROVIDER=mock); the flow is identical to a gateway checkout,
 * only the checkout page lives inside the app. The spec therefore never
 * names a gateway - it only exercises the app's own behaviour.
 */

type Slot = {
  startTime: string
  endTime: string
  scheduleId: string
}

/** ISO date for a day offset from today in PHT (UTC+8). */
function phtDateAfter(days: number): string {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
  }).format(new Date())
  const [year, month, day] = today.split("-").map(Number)
  if (!year || !month || !day) {
    throw new Error(`Could not parse the PHT date "${today}"`)
  }
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10)
}

/**
 * Find an open weekday slot far enough ahead for the seeded Mon-Fri
 * availability and for the patient to cancel it during cleanup.
 */
async function findFutureSlot(
  request: APIRequestContext,
  doctorId: string,
): Promise<Slot> {
  for (let offset = 3; offset <= 17; offset++) {
    const date = phtDateAfter(offset)
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
    if (weekday === 0 || weekday === 6) continue

    const slots = await trpcGet<Slot[]>(
      request,
      "availability.getAvailableSlots",
      { doctorId, date },
    )
    const slot = slots[0]
    if (slot) return slot
  }
  throw new Error("No bookable weekday slot found in the next two weeks")
}

test.describe("Consultation payment", () => {
  test.describe.configure({ mode: "serial" })

  let appointmentId = ""

  test("1 - the appointment page shows the consultation fee", async ({
    page,
  }) => {
    await loginAs(page, "patient")

    const doctors = await trpcGet<Array<{ id: string }>>(
      page.request,
      "doctors.list",
      {},
    )
    const doctor = doctors[0]
    if (!doctor) throw new Error("the seed provides an approved doctor")

    const slot = await findFutureSlot(page.request, doctor.id)
    const appointment = await trpcPost<{ id: string }>(
      page.request,
      "appointments.create",
      {
        doctorId: doctor.id,
        scheduleId: slot.scheduleId,
        startTime: slot.startTime,
        endTime: slot.endTime,
        reason: "Payment flow test",
        type: "VIDEO",
        consultationDataSharingConsent: {
          granted: true,
          version: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
        },
        remoteConsultationConsent: {
          granted: true,
          version: REMOTE_CONSULTATION_NOTICE_VERSION,
        },
      },
    )
    appointmentId = appointment.id
    expect(appointmentId).toBeTruthy()

    await page.goto(`/patient/appointments/${appointmentId}`)
    await expect(page.getByRole("main")).toBeVisible()

    await expect(page.getByText(/consultation fee/i).first()).toBeVisible({
      timeout: 15_000,
    })
    // The amount comes from the doctor (₱500.00 in the seed).
    await expect(page.getByText(/₱500\.00/).first()).toBeVisible()
    await expect(page.getByRole("button", { name: /pay now/i })).toBeVisible()
    // The app states plainly that this deployment does not charge money.
    await expect(page.getByText(/test mode/i).first()).toBeVisible({
      timeout: 15_000,
    })
  })

  test("2 - the patient pays through the checkout page", async ({ page }) => {
    await loginAs(page, "patient")

    await page.goto(`/patient/appointments/${appointmentId}`)
    await page
      .getByRole("button", { name: /pay now/i })
      .first()
      .click({ timeout: 15_000 })

    // The local test checkout is an internal page.
    await expect(page).toHaveURL(/\/patient\/payments\/checkout\//, {
      timeout: 15_000,
    })
    await expect(page.getByText(/consultation payment/i).first()).toBeVisible()
    await expect(page.getByText(/₱500\.00/).first()).toBeVisible()

    await page.getByRole("button", { name: /^pay now$/i }).click()

    // Back on the appointment with the receipt.
    await expect(page).toHaveURL(
      new RegExp(`/patient/appointments/${appointmentId}`),
      {
        timeout: 15_000,
      },
    )
    await expect(page.getByText(/^paid$/i).first()).toBeVisible({
      timeout: 15_000,
    })
  })

  test("3 - the payment shows up in the patient's payment history", async ({
    page,
  }) => {
    await loginAs(page, "patient")

    await page.goto("/patient/payments")
    await expect(page.getByRole("main")).toBeVisible()

    await expect(page.getByText(/payment history/i).first()).toBeVisible({
      timeout: 15_000,
    })

    // Scope to this run's appointment so stale payments from earlier runs
    // cannot make the assertion pass on their own.
    const paymentItem = page.locator("li").filter({
      has: page.locator(`a[href="/patient/appointments/${appointmentId}"]`),
    })
    await expect(paymentItem).toBeVisible({ timeout: 15_000 })
    await expect(paymentItem).toContainText(/₱\s*500\.00/)
    await expect(paymentItem.getByText(/^paid$/i)).toBeVisible()
  })

  test("4 - an already-paid appointment cannot be paid twice", async ({
    page,
  }) => {
    await loginAs(page, "patient")

    await page.goto(`/patient/appointments/${appointmentId}`)
    // The settled state replaces the "Pay now" button.
    await expect(page.getByRole("button", { name: /pay now/i })).toHaveCount(
      0,
      {
        timeout: 15_000,
      },
    )
  })

  test("5 - the admin console lists the payment", async ({ page }) => {
    try {
      await loginAs(page, "admin")

      await page.goto("/admin/payments")
      const main = page.getByRole("main")
      await expect(main).toBeVisible()
      await expect(main.getByText(/^payments$/i).first()).toBeVisible()

      // The desktop layout shows payments in a table, newest first.
      const table = main.getByRole("table")
      await expect(table).toBeVisible({ timeout: 15_000 })

      const row = table
        .locator("tbody")
        .getByRole("row")
        .filter({ hasText: /Alice Johnson/ })
        .first()
      await expect(row).toBeVisible({ timeout: 15_000 })
      await expect(row).toContainText(/₱\s*500\.00/)
      await expect(row.getByText(/^paid$/i)).toBeVisible()
    } finally {
      // Release the slot so repeated local runs stay bookable. Admin can
      // cancel regardless of the patient cancellation window.
      if (appointmentId) {
        try {
          await trpcPost(page.request, "appointments.cancel", {
            id: appointmentId,
          })
        } catch {
          // Cleanup is best-effort: never mask the payment assertions above.
        }
      }
    }
  })
})
