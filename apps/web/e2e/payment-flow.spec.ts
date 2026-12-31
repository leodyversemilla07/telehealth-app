import { expect, test } from "@playwright/test"
import { loginAs } from "./helpers"

/**
 * Consultation payment flow (local test provider).
 *
 * The seed creates one appointment for Alice ("seed-appointment-1"). This
 * spec walks the whole money path in the browser:
 *
 *   appointment page → "Pay now" → checkout page → paid → receipt on the
 *   appointment page
 *
 * The local test provider is the default in development/CI
 * (PAYMENTS_PROVIDER=mock); the flow is identical to a gateway checkout,
 * only the checkout page lives inside the app. The spec therefore never
 * names a gateway — it only exercises the app's own behaviour.
 */

test.describe("Consultation payment", () => {
  test.describe.configure({ mode: "serial" })

  test("1 - the appointment page shows the consultation fee", async ({
    page,
  }) => {
    await loginAs(page, "patient")

    await page.goto("/patient/appointments/seed-appointment-1")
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

    await page.goto("/patient/appointments/seed-appointment-1")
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
      /\/patient\/appointments\/seed-appointment-1/,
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
    await expect(page.getByText(/₱500\.00/).first()).toBeVisible()
    await expect(page.getByText(/^paid$/i).first()).toBeVisible()
  })

  test("4 - an already-paid appointment cannot be paid twice", async ({
    page,
  }) => {
    await loginAs(page, "patient")

    await page.goto("/patient/appointments/seed-appointment-1")
    // The settled state replaces the "Pay now" button.
    await expect(page.getByRole("button", { name: /pay now/i })).toHaveCount(
      0,
      {
        timeout: 15_000,
      },
    )
  })

  test("5 - the admin console lists the payment", async ({ page }) => {
    await loginAs(page, "admin")

    await page.goto("/admin/payments")
    const main = page.getByRole("main")
    await expect(main).toBeVisible()
    await expect(main.getByText(/^payments$/i).first()).toBeVisible()

    // The desktop layout shows payments in a table row.
    const table = main.getByRole("table")
    await expect(table).toBeVisible({ timeout: 15_000 })

    const row = table.getByRole("row", { name: /alice johnson/i })
    await expect(row).toBeVisible({ timeout: 15_000 })
    await expect(row).toContainText(/₱\s*500\.00/)
    await expect(row.getByText(/^paid$/i)).toBeVisible()
  })
})
