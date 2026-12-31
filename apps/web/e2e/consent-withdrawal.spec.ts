import { readFile } from "node:fs/promises"
import { expect, test } from "@playwright/test"
import {
  CONSULTATION_DATA_SHARING_CONSENT_TYPE,
  CONSULTATION_DATA_SHARING_NOTICE_VERSION,
  REMOTE_CONSULTATION_CONSENT_TYPE,
  REMOTE_CONSULTATION_NOTICE_VERSION,
} from "@workspace/shared"
import {
  cancelAppointmentAsPatient,
  findFutureSlot,
  loginAs,
  trpcGet,
  trpcPost,
} from "./helpers"

/**
 * Consent withdrawal and consent-history export (SRS F-APPT-11/12).
 *
 * The spec books its own appointment through the tRPC API (the browser
 * context shares the session cookie), withdraws the consent in the UI and
 * checks that the appointment was cancelled. The seeded appointment stays
 * untouched so the other specs can use it.
 */

type ConsentLog = {
  id: string
  consentType: string
  granted: boolean
  appointmentId: string | null
  policyVersion: string | null
}

type ConsentExport = {
  recordCount: number
  records: Array<{
    consentType: string
    granted: boolean
    scope: string
    appointmentId: string | null
    noticeVersion: string | null
  }>
}

test.describe("Consent withdrawal and export", () => {
  test.describe.configure({ mode: "serial" })

  let appointmentId = ""

  test.afterAll(async ({ browser }) => {
    // No-op once withdrawal cancelled it; releases the slot if a test failed
    // before the withdrawal completed.
    await cancelAppointmentAsPatient(browser, appointmentId)
  })

  test("1 - the patient books an appointment for the withdrawal test", async ({
    page,
  }) => {
    await loginAs(page, "patient")

    const doctors = await trpcGet<
      Array<{ id: string; user: { name: string } }>
    >(page.request, "doctors.list", {})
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
        reason: "Consent withdrawal test",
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

    // The two newest entries must be this run's revocations for this
    // appointment — older revoked entries from previous runs must not satisfy
    // the check.
    const logs = await trpcGet<ConsentLog[]>(page.request, "consent.list")
    const recent = logs.slice(0, 2)
    expect(recent).toHaveLength(2)
    const dataSharing = recent.find(
      (log) => log.consentType === CONSULTATION_DATA_SHARING_CONSENT_TYPE,
    )
    expect(dataSharing).toMatchObject({
      granted: false,
      appointmentId,
      policyVersion: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
    })
    const remote = recent.find(
      (log) => log.consentType === REMOTE_CONSULTATION_CONSENT_TYPE,
    )
    expect(remote).toMatchObject({
      granted: false,
      appointmentId,
      policyVersion: REMOTE_CONSULTATION_NOTICE_VERSION,
    })

    await page.goto("/patient/settings/privacy")
    await expect(page.getByRole("main")).toBeVisible()

    await expect(page.getByText(/consent history/i).first()).toBeVisible({
      timeout: 15_000,
    })
    // The revoked entry shows up as "Revoked" in the history.
    await expect(page.getByText(/revoked/i).first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(
      page.getByText("Consultation Data Sharing").first(),
    ).toBeVisible({ timeout: 15_000 })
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

    // The downloaded file must actually contain this appointment's revocation.
    const path = await download.path()
    if (!path) throw new Error("The consent history download has no file")
    const exportData = JSON.parse(await readFile(path, "utf8")) as ConsentExport
    expect(exportData.recordCount).toBe(exportData.records.length)

    const revocations = exportData.records.filter(
      (record) =>
        record.appointmentId === appointmentId && record.granted === false,
    )
    const dataSharing = revocations.find(
      (record) => record.consentType === CONSULTATION_DATA_SHARING_CONSENT_TYPE,
    )
    expect(dataSharing).toMatchObject({
      scope: "appointment",
      noticeVersion: CONSULTATION_DATA_SHARING_NOTICE_VERSION,
    })
    const remote = revocations.find(
      (record) => record.consentType === REMOTE_CONSULTATION_CONSENT_TYPE,
    )
    expect(remote).toMatchObject({
      scope: "appointment",
      noticeVersion: REMOTE_CONSULTATION_NOTICE_VERSION,
    })
  })
})
