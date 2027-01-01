import { expect, type Page, test } from "@playwright/test"
import {
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import {
  createFixturePatient,
  deleteAuditLogsForTargets,
  deleteFixtureUsers,
  getAuditLogsForTarget,
  getDoctorProfileByUserId,
  getPaymentByAppointmentId,
  getUserByEmail,
  uniqueToken,
} from "./db-fixtures"
import { findFutureSlot, loginAs, trpcGet, trpcPost } from "./helpers"

/**
 * Admin payment refund E2E coverage (SRS F-PAY-06).
 *
 * A unique fixture patient books and pays for a fresh appointment. The admin
 * refunds the settled payment through the payments console, and the spec
 * verifies the provider-backed status transition in the database and API plus
 * the audit-log entry. Deleting the fixture patient in `afterAll` cascades the
 * appointment, payment, session, and profile rows; audit rows are cleaned
 * separately because AuditLog has no foreign keys.
 */

const BASE_URL = process.env.WEB_URL || "http://localhost:3000"

async function loginAsFixturePatient(
  page: Page,
  email: string,
  password: string,
) {
  await page.goto("/sign-in")
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: /sign in/i }).click()
  await expect(page).toHaveURL(/\/patient\/dashboard/, { timeout: 15_000 })
}

test.describe("Admin payment refunds (F-PAY-06)", () => {
  const token = uniqueToken("refund")
  const email = `${token}@example.com`
  const name = `E2E Refund Patient ${token}`
  const password = "Fixture123!"
  const refundReason = `Duplicate consultation charge ${token}`

  let patientUserId = ""
  let appointmentId = ""

  test.afterAll(async () => {
    if (appointmentId) {
      await deleteAuditLogsForTargets([appointmentId])
    }
    if (patientUserId) {
      await deleteFixtureUsers([patientUserId])
    }
  })

  test("refunds a settled payment through the admin console and records it", async ({
    browser,
  }) => {
    const patient = await createFixturePatient({
      email,
      name,
      password,
    })
    patientUserId = patient.id

    const seededDoctorUser = await getUserByEmail("doctor@example.com")
    if (!seededDoctorUser) throw new Error("the seed provides the doctor")
    const doctorProfile = await getDoctorProfileByUserId(seededDoctorUser.id)
    if (!doctorProfile) throw new Error("the seed provides a doctor profile")

    const patientContext = await browser.newContext({ baseURL: BASE_URL })
    const adminContext = await browser.newContext({ baseURL: BASE_URL })
    try {
      const patientPage = await patientContext.newPage()
      await loginAsFixturePatient(patientPage, email, password)

      const slot = await findFutureSlot(
        patientPage.request,
        doctorProfile.id,
        90,
        115,
      )
      const appointment = await trpcPost<{ id: string }>(
        patientPage.request,
        "appointments.create",
        {
          doctorId: doctorProfile.id,
          scheduleId: slot.scheduleId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          reason: `E2E refund ${token}`,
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

      const checkout = await trpcPost<{ reference: string; status: string }>(
        patientPage.request,
        "payments.createCheckout",
        { appointmentId },
      )
      expect(checkout.status).toBe("PENDING")
      expect(checkout.reference).toBeTruthy()

      const paid = await trpcPost<{ status: string }>(
        patientPage.request,
        "payments.confirm",
        { reference: checkout.reference },
      )
      expect(paid.status).toBe("PAID")

      const payment = await getPaymentByAppointmentId(appointmentId)
      expect(payment?.status).toBe("PAID")
      if (!payment) throw new Error("payment fixture was not created")
      const paymentId = payment.id
      const provider = payment.provider

      const adminPage = await adminContext.newPage()
      await loginAs(adminPage, "admin")
      await adminPage.goto("/admin/payments")
      await expect(
        adminPage
          .getByRole("main")
          .getByText("Payments", { exact: true })
          .first(),
      ).toBeVisible({ timeout: 15_000 })

      const table = adminPage.getByRole("table")
      await expect(table).toBeVisible({ timeout: 15_000 })
      const row = table.locator("tbody tr").filter({ hasText: name }).first()
      await expect(row).toBeVisible({ timeout: 15_000 })
      await expect(row).toContainText(/₱\s*500\.00/)
      await expect(row.getByText(/^Paid$/i)).toBeVisible()

      await row.getByRole("button", { name: "Refund" }).click()
      const dialog = adminPage.getByRole("dialog", { name: "Refund payment" })
      await expect(dialog).toBeVisible()
      const confirmRefund = dialog.getByRole("button", {
        name: "Refund",
        exact: true,
      })
      await expect(confirmRefund).toBeDisabled()
      await dialog.locator("#refund-reason").fill("ab")
      await expect(confirmRefund).toBeDisabled()
      await dialog.locator("#refund-reason").fill(refundReason)
      await expect(confirmRefund).toBeEnabled()
      await confirmRefund.click()

      await expect(adminPage.getByText("Payment refunded.")).toBeVisible({
        timeout: 15_000,
      })
      await expect(row.getByText(/^Refunded$/i)).toBeVisible({
        timeout: 15_000,
      })
      await expect(row.getByRole("button", { name: "Refund" })).toHaveCount(0)

      await expect
        .poll(async () => {
          const updated = await getPaymentByAppointmentId(appointmentId)
          return {
            status: updated?.status,
            hasRefundedAt: updated?.refundedAt instanceof Date,
          }
        })
        .toEqual({ status: "REFUNDED", hasRefundedAt: true })

      const apiPayment = await trpcGet<{
        id: string
        status: string
        refundedAt: string | null
      }>(adminPage.request, "payments.byId", { id: paymentId })
      expect(apiPayment.id).toBe(paymentId)
      expect(apiPayment.status).toBe("REFUNDED")
      expect(apiPayment.refundedAt).toBeTruthy()

      const logs = await getAuditLogsForTarget(appointmentId)
      const refundLogs = logs.filter(
        (log) => log.action === "Refunded consultation fee",
      )
      expect(refundLogs.length).toBeGreaterThanOrEqual(1)
      const latest = refundLogs[0]
      expect(latest?.actorEmail).toBe("admin@example.com")
      expect(latest?.targetId).toBe(appointmentId)
      expect(latest?.reason).toBe(
        `Reason: ${refundReason}; Provider: ${provider}`,
      )
    } finally {
      await patientContext.close()
      await adminContext.close()
    }
  })
})
