import { expect, test } from "@playwright/test"
import {
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import { expectPageAccessible } from "./a11y"
import {
  cancelAppointmentAsPatient,
  findFutureSlot,
  loginAs,
  phtDateAfter,
  trpcGet,
  trpcPost,
} from "./helpers"

/**
 * Consultation charting -> prescription -> records flow.
 *
 * Books its own far-future appointment (kept out of the near-term booking
 * horizon used by the other specs), moves it through the doctor's status
 * workflow and completes the clinical chart in the browser. Every value
 * contains a per-run token so accumulated local consultations, prescriptions
 * and records cannot satisfy the assertions on their own.
 */

type ConsultationRecord = {
  id: string
  diagnosis: string | null
  doctorNotes: string | null
  plan: string | null
  afterVisitInstructions: string | null
  followUpDate: string | null
  prescriptions: Array<{
    id: string
    medicationName: string
    dosage: string
    frequency: string
    duration: string
    instructions: string | null
  }>
}

test.describe("Consultation charting, prescriptions, and records", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 })

  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const reason = `E2E consultation flow ${runId}`
  const diagnosis = `E2E Acute Pharyngitis ${runId}`
  const doctorNotes = `E2E subjective and objective findings ${runId}`
  const plan = `E2E treatment plan ${runId}`
  const afterVisitInstructions = `E2E after-visit instructions ${runId}`
  const followUpDate = phtDateAfter(14)
  const medicationName = `E2E Amoxicillin ${runId}`
  const dosage = "500mg"
  const frequency = "Three times a day (TID)"
  const duration = "7 days"
  const medicationInstructions = `E2E take with food ${runId}`

  let appointmentId = ""
  let patientId = ""
  let prescriptionId = ""

  test.afterAll(async ({ browser }) => {
    // No-op once the chart completed the appointment; releases the slot if a
    // test failed before charting finished.
    await cancelAppointmentAsPatient(browser, appointmentId)
  })

  test("1 - patient books an appointment for the flow", async ({ page }) => {
    await loginAs(page, "patient")

    const me = await trpcGet<{ user: { id: string } }>(page.request, "users.me")
    patientId = me.user.id

    const doctors = await trpcGet<Array<{ id: string }>>(
      page.request,
      "doctors.list",
      {},
    )
    const doctor = doctors[0]
    if (!doctor) throw new Error("the seed provides an approved doctor")

    // Keep this completed fixture away from the near-term slots that the
    // payment/consent specs search when they book their own appointments.
    const slot = await findFutureSlot(page.request, doctor.id, 30, 60)
    const appointment = await trpcPost<{ id: string }>(
      page.request,
      "appointments.create",
      {
        doctorId: doctor.id,
        scheduleId: slot.scheduleId,
        startTime: slot.startTime,
        endTime: slot.endTime,
        reason,
        symptoms: `E2E sore throat and fever ${runId}`,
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
    expect(patientId).toBeTruthy()
  })

  test("2 - doctor charts the consultation and issues a prescription", async ({
    page,
  }) => {
    await loginAs(page, "doctor")

    // Move the fixture through the allowed status transitions so the charting
    // form is available without requiring a live media server in E2E.
    for (const status of ["CONFIRMED", "IN_PROGRESS", "COMPLETED"] as const) {
      await trpcPost(page.request, "appointments.updateStatus", {
        id: appointmentId,
        status,
      })
    }

    await page.goto(`/doctor/consultations/${appointmentId}`)
    await expect(page.getByText(/clinical charting console/i)).toBeVisible({
      timeout: 15_000,
    })

    await page.getByLabel(/diagnostic assessment/i).fill(diagnosis)
    await page.getByLabel(/subjective & objective findings/i).fill(doctorNotes)
    await page.getByLabel(/treatment plan & instructions/i).fill(plan)
    await page
      .getByLabel(/instructions for the patient/i)
      .fill(afterVisitInstructions)
    await page.getByLabel(/recommended follow-up date/i).fill(followUpDate)

    await page.getByLabel(/medication name/i).fill(medicationName)
    await page.getByLabel(/dosage \/ concentration/i).fill(dosage)
    await page.getByLabel("Frequency", { exact: true }).fill(frequency)
    await page.getByLabel("Duration", { exact: true }).fill(duration)
    await page.getByLabel(/specific instructions/i).fill(medicationInstructions)
    await page.getByRole("button", { name: /add medication/i }).click()
    await expect(page.getByText(medicationName).first()).toBeVisible()

    await page.getByRole("button", { name: /complete & submit chart/i }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(/finalize clinical record/i)).toBeVisible()
    await dialog.getByRole("button", { name: /yes, finalize chart/i }).click()

    await expect(page).toHaveURL(/\/doctor\/consultations$/, {
      timeout: 15_000,
    })

    // Verify the persisted chart is tied to this run's appointment as well.
    const consultation = await trpcGet<ConsultationRecord>(
      page.request,
      "records.byAppointment",
      { appointmentId },
    )
    expect(consultation.diagnosis).toBe(diagnosis)
    expect(consultation.doctorNotes).toBe(doctorNotes)
    expect(consultation.plan).toBe(plan)
    expect(consultation.afterVisitInstructions).toBe(afterVisitInstructions)
    expect(consultation.followUpDate).toBe(followUpDate)

    const prescription = consultation.prescriptions.find(
      (rx) => rx.medicationName === medicationName,
    )
    expect(prescription).toMatchObject({
      dosage,
      frequency,
      duration,
      instructions: medicationInstructions,
    })
    prescriptionId = prescription?.id ?? ""
    expect(prescriptionId).toBeTruthy()

    const appointment = await trpcGet<{ status: string }>(
      page.request,
      "appointments.findOne",
      { id: appointmentId },
    )
    expect(appointment.status).toBe("COMPLETED")

    // The saved chart renders in the doctor's read-only preview.
    await page.goto(`/doctor/consultations/${appointmentId}`)
    await expect(page.getByText(/signed ehr clinical chart/i)).toBeVisible({
      timeout: 15_000,
    })
    const main = page.getByRole("main")
    for (const value of [
      diagnosis,
      doctorNotes,
      plan,
      afterVisitInstructions,
      medicationName,
      dosage,
      frequency,
      duration,
      medicationInstructions,
    ]) {
      await expect(main.getByText(value).first()).toBeVisible()
    }
    await expect(main.locator(`time[datetime="${followUpDate}"]`)).toBeVisible()
    await expectPageAccessible(page, "doctor signed chart preview")
  })

  test("3 - doctor sees the chart in the patient history", async ({ page }) => {
    await loginAs(page, "doctor")

    await page.goto(`/doctor/patients/${patientId}`)
    const main = page.getByRole("main")
    await expect(main).toBeVisible()

    const card = main
      .locator('[data-slot="card"]')
      .filter({ hasText: diagnosis })
    await expect(card).toHaveCount(1, { timeout: 15_000 })
    await expect(card).toContainText(doctorNotes)
    await expect(card).toContainText(plan)
    await expect(card).toContainText(medicationName)
    await expect(card).toContainText(dosage)
    await expect(card).toContainText(frequency)
    await expect(card).toContainText(duration)
    await expect(card).toContainText(medicationInstructions)
  })

  test("4 - patient sees the consultation, after-visit summary, and prescription detail", async ({
    page,
  }) => {
    await loginAs(page, "patient")

    // Medical records card.
    await page.goto("/patient/records")
    const recordsMain = page.getByRole("main")
    await expect(recordsMain).toBeVisible()
    const recordCard = recordsMain
      .locator('[data-slot="card"]')
      .filter({ hasText: diagnosis })
    await expect(recordCard).toHaveCount(1, { timeout: 15_000 })
    await expect(recordCard).toContainText(doctorNotes)
    await expect(recordCard).toContainText(plan)
    await expect(recordCard).toContainText(medicationName)
    await expect(recordCard).toContainText(dosage)
    await expect(recordCard).toContainText(frequency)
    await expect(recordCard).toContainText(duration)
    await expect(recordCard).toContainText(medicationInstructions)

    // Patient appointment page publishes the after-visit summary.
    await page.goto(`/patient/appointments/${appointmentId}`)
    const appointmentMain = page.getByRole("main")
    await expect(appointmentMain).toBeVisible()
    const summary = page.getByRole("region", {
      name: /after-visit summary/i,
    })
    await expect(summary).toBeVisible({ timeout: 15_000 })
    await expect(summary).toContainText(afterVisitInstructions)
    await expect(
      summary.locator(`time[datetime="${followUpDate}"]`),
    ).toBeVisible()
    await expect(appointmentMain.getByText(diagnosis).first()).toBeVisible()
    await expect(
      appointmentMain.getByText(medicationName).first(),
    ).toBeVisible()

    // Prescriptions list navigates to the prescription detail route.
    await page.goto("/patient/prescriptions")
    const prescriptionsMain = page.getByRole("main")
    await expect(prescriptionsMain).toBeVisible()
    const prescriptionCard = prescriptionsMain
      .locator('[data-slot="card"]')
      .filter({ hasText: medicationName })
    await expect(prescriptionCard).toHaveCount(1, { timeout: 15_000 })
    await expect(prescriptionCard).toContainText(dosage)
    await expect(prescriptionCard).toContainText(frequency)
    await expect(prescriptionCard).toContainText(duration)
    await expect(prescriptionCard).toContainText(medicationInstructions)
    await expect(prescriptionCard).toContainText(diagnosis)

    await prescriptionCard.getByRole("link", { name: /view details/i }).click()
    await expect(page).toHaveURL(
      new RegExp(`/patient/prescriptions/${prescriptionId}$`),
      { timeout: 15_000 },
    )

    const detailMain = page.getByRole("main")
    await expect(
      detailMain.getByText("Prescription Details").first(),
    ).toBeVisible()
    await expect(detailMain.getByText(medicationName).first()).toBeVisible()
    await expect(detailMain.getByText(dosage).first()).toBeVisible()
    await expect(detailMain.getByText(frequency).first()).toBeVisible()
    await expect(detailMain.getByText(duration).first()).toBeVisible()
    await expect(
      detailMain.getByText(medicationInstructions).first(),
    ).toBeVisible()
    await expect(detailMain.getByText(diagnosis).first()).toBeVisible()
    await expectPageAccessible(page, "patient prescription detail")
  })
})
