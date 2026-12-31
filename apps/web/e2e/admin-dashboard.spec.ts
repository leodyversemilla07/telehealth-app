import { expect, test } from "@playwright/test"
import { expectPageTitle, loginAs } from "./helpers"

/**
 * End-to-end coverage for the Admin portal:
 *   - Admin dashboard renders platform metrics (users, patients, appointments, etc.)
 *   - Admin user management page lists the seeded accounts
 *
 * Prerequisites: seed data applied (see e2e/helpers.ts for canonical credentials).
 */

test.describe("Admin Portal", () => {
  test("admin dashboard renders platform metrics", async ({ page }) => {
    await loginAs(page, "admin")
    await page.goto("/admin/dashboard")
    await expectPageTitle(page, /platform administration/i)

    // Primary stats cards
    await expect(page.getByText(/total users/i).first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText(/total patients/i).first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText(/appointments/i).first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText(/approved doctors/i).first()).toBeVisible({
      timeout: 15_000,
    })

    // Secondary status cards
    await expect(page.getByText(/pending approval/i).first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText(/banned users/i).first()).toBeVisible({
      timeout: 15_000,
    })
  })

  test("admin can open the user management page", async ({ page }) => {
    await loginAs(page, "admin")
    await page.goto("/admin/users")
    const main = page.getByRole("main")
    // Repeated local runs accumulate sign-up accounts, which pushes the
    // seeded admin off the first page (newest first). Search for it instead
    // of relying on it landing on page 1.
    await main
      .getByLabel("Search users by name or email")
      .fill("admin@example.com")
    const table = main.getByRole("table", { includeHidden: true })
    const email = main.getByText("admin@example.com", { exact: true })
    await expect(
      table.getByRole("cell", { name: "admin@example.com", exact: true }),
    ).toBeVisible({
      timeout: 15_000,
    })
    await expect(email.filter({ visible: true })).toHaveCount(1)

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(table).toBeHidden()
    await expect(email.filter({ visible: true })).toHaveCount(1)
  })
})
