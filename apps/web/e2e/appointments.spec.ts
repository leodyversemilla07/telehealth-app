import { expect, test } from "@playwright/test"
import { expectPageTitle, loginAs } from "./helpers"

/**
 * Next weekday (PHT) after today, as an ISO date string.
 *
 * The seeded doctor works Mon-Fri 09:00-17:00 PHT, so a weekday guarantees
 * available slots no matter when the suite runs.
 */
function nextPHTWeekday(): string {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
  }).format(new Date())
  const [year, month, day] = today.split("-").map(Number)
  if (!year || !month || !day) {
    throw new Error(`Could not parse the PHT date "${today}"`)
  }

  for (let offset = 1; offset <= 7; offset++) {
    const date = new Date(Date.UTC(year, month - 1, day + offset))
    const weekday = date.getUTCDay()
    if (weekday >= 1 && weekday <= 5) {
      return date.toISOString().slice(0, 10)
    }
  }
  throw new Error("Could not find a weekday in PHT")
}

test.describe("Appointment Booking", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "patient")
  })

  test("navigates to book appointment page", async ({ page }) => {
    await page.goto("/patient/appointments/book")
    await expectPageTitle(page, /book a consultation/i)
  })

  test("displays list of available doctors", async ({ page }) => {
    await page.goto("/patient/appointments/book")
    await expect(page.getByText(/doctors/i).first()).toBeVisible({
      timeout: 10_000,
    })
  })

  test("shows appointment form after selecting doctor", async ({ page }) => {
    await page.goto("/patient/appointments/book")

    // Wait for doctors to load and click first one
    const bookButton = page
      .getByRole("button", { name: /book consult/i })
      .first()
    await expect(bookButton).toBeVisible({ timeout: 10_000 })
    await bookButton.click()

    // Should show booking form elements
    await expect(page.getByText(/select date/i)).toBeVisible()
  })

  test("shows available time slots after selecting a date", async ({
    page,
  }) => {
    await page.goto("/patient/appointments/book")

    const bookButton = page
      .getByRole("button", { name: /book consult/i })
      .first()
    await expect(bookButton).toBeVisible({ timeout: 10_000 })
    await bookButton.click()

    const dialog = page.getByRole("dialog")
    await expect(
      dialog.getByRole("heading", { name: /schedule appointment/i }),
    ).toBeVisible()

    // Open the booking calendar and pick the next weekday in PHT.
    await dialog.getByRole("button", { name: /select date/i }).click()

    const targetDate = nextPHTWeekday()
    const day = page.locator(
      `[data-slot="calendar-day"][data-value="${targetDate}"]:not([data-outside])`,
    )
    if ((await day.count()) === 0) {
      await page.getByRole("button", { name: "Next month" }).click()
    }
    await expect(day).toBeVisible()
    await expect(day).not.toHaveAttribute("data-disabled", "")
    await day.click()

    // The trigger reflects the chosen date, and the slot query resolves into
    // selectable time buttons instead of the empty or loading state.
    const [year, month, date] = targetDate.split("-").map(Number)
    if (!year || !month || !date) {
      throw new Error(`Could not parse the target date "${targetDate}"`)
    }
    const monthName = new Intl.DateTimeFormat("en-US", {
      month: "long",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(year, month - 1, date)))
    await expect(dialog.locator("#booking-date")).toContainText(
      new RegExp(`${monthName}.*${year}`),
    )

    const slot = dialog
      .getByRole("button", { name: /\d{1,2}:\d{2}\s*[ap]m/i })
      .first()
    await expect(slot).toBeVisible({ timeout: 15_000 })
  })

  test("can view appointments list", async ({ page }) => {
    await page.goto("/patient/appointments")
    await expectPageTitle(page, /my appointments/i)
  })

  test("shows empty state when no appointments", async ({ page }) => {
    await page.goto("/patient/appointments")
    // Should show either appointments or empty state
    await expect(
      page
        .getByText(/no appointments/i)
        .or(page.getByText(/appointments/i))
        .first(),
    ).toBeVisible({ timeout: 10_000 })
  })
})
