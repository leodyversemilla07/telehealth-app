import { expect, test } from "@playwright/test"
import { expectPageTitle, loginAs } from "./helpers"

/**
 * End-to-end coverage for the patient chat page:
 *   - Patient opens the Messages screen
 *   - Patient messages their doctor and the sent message is displayed
 *
 * Prerequisites: seed data applied (see e2e/helpers.ts for canonical credentials).
 *
 * Chat authorization (ChatService.assertCanChat) requires a shared
 * appointment: the seed creates Alice -> Dr. Maria Santos (seed-appointment-1),
 * so the patient sees Dr. Santos in the "New Chat" contacts list.
 */

test.describe("Patient Chat", () => {
  test("patient can send a message to their doctor", async ({ page }) => {
    await loginAs(page, "patient")
    await page.goto("/patient/chat")
    await expectPageTitle(page, /messages/i)

    // Switch to the "New Chat" tab — contacts are derived from appointments
    await page.getByRole("button", { name: /new chat/i }).click()
    await page
      .getByRole("button", { name: /Dr\. Maria Santos/ })
      .first()
      .click({ timeout: 15_000 })

    // The composer becomes available once a contact is selected
    const composer = page.getByPlaceholder("Type a message...")
    await expect(composer).toBeVisible({ timeout: 10_000 })

    // Unique per run so a message left by an earlier local run cannot make
    // the assertion pass if sending fails.
    const message = `Hello from the patient portal ${Date.now()}`
    await composer.fill(message)
    await composer.press("Enter")

    // The sent message is displayed in the conversation window
    await expect(page.getByText(message).first()).toBeVisible({
      timeout: 15_000,
    })
  })
})
