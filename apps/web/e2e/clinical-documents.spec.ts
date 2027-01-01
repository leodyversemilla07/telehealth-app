import { readFile } from "node:fs/promises"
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
  loginAsOtherPatient,
  trpcGet,
  trpcPost,
} from "./helpers"

/**
 * Clinical document upload, download, validation, and access-control flow.
 *
 * Books its own appointment and uploads a per-run PDF so accumulated local
 * rows can never satisfy the assertions. The appointment is cancelled in
 * `afterAll` to release its slot for later specs.
 */

type MedicalDocument = {
  id: string
  appointmentId: string
  type: "LAB_RESULT" | "PRESCRIPTION" | "IMAGING" | "OTHER"
  fileName: string
  mimeType: string
  sizeBytes: number
  createdAt: string
  fileUrl: string
}

type ApiErrorBody = {
  statusCode?: number
  message?: string
  code?: string
  details?: unknown
}

type TrpcErrorBody = {
  error?: {
    message?: string
    data?: { code?: string }
  }
}

const MAX_FILE_BYTES = 10 * 1024 * 1024

test.describe("Clinical documents", () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 })

  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const reason = `E2E clinical document upload ${runId}`
  const fileName = `e2e-lab-result-${runId}.pdf`
  const pdfBytes = Buffer.from(
    `%PDF-1.4\n% E2E clinical document ${runId}\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`,
    "utf8",
  )

  let appointmentId = ""
  let documentId = ""

  test.afterAll(async ({ browser }) => {
    // Releases the slot even when a test above failed before cleanup.
    await cancelAppointmentAsPatient(browser, appointmentId)
  })

  test("1 - patient books an appointment for the document flow", async ({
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
        reason,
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

  test("2 - patient uploads a document and downloads it", async ({ page }) => {
    await loginAs(page, "patient")
    await page.goto(`/patient/appointments/${appointmentId}`)
    const main = page.getByRole("main")
    await expect(main.getByText("Medical Documents").first()).toBeVisible({
      timeout: 15_000,
    })

    const uploadButton = page.getByRole("button", {
      name: /upload document/i,
    })
    await expect(uploadButton).toBeDisabled()

    await page.locator("#doc-type").click()
    await page.getByRole("option", { name: "Lab Result", exact: true }).click()

    const fileInput = page.locator(`#doc-file-${appointmentId}`)
    await fileInput.setInputFiles({
      name: fileName,
      mimeType: "application/pdf",
      buffer: pdfBytes,
    })
    await expect(main.getByText(fileName)).toBeVisible()
    await expect(uploadButton).toBeEnabled()
    await uploadButton.click()

    await expect(
      page.getByText("Document uploaded successfully").first(),
    ).toBeVisible({ timeout: 15_000 })

    const row = page.locator("li").filter({ hasText: fileName })
    await expect(row).toHaveCount(1, { timeout: 15_000 })
    await expect(row).toContainText("Lab Result")
    await expect(row).toContainText(`${pdfBytes.length} B`)

    const docs = await trpcGet<MedicalDocument[]>(
      page.request,
      "documents.byAppointment",
      { appointmentId },
    )
    const uploaded = docs.find((doc) => doc.fileName === fileName)
    expect(uploaded).toMatchObject({
      appointmentId,
      type: "LAB_RESULT",
      fileName,
      mimeType: "application/pdf",
      sizeBytes: pdfBytes.length,
    })
    expect(uploaded?.fileUrl).toBe(`/api/documents/${uploaded?.id}/file`)
    documentId = uploaded?.id ?? ""
    expect(documentId).toBeTruthy()

    const mine = await trpcGet<MedicalDocument[]>(
      page.request,
      "documents.mine",
    )
    expect(mine.some((doc) => doc.id === documentId)).toBe(true)

    const downloadPromise = page.waitForEvent("download", {
      timeout: 20_000,
    })
    await row.getByRole("button", { name: /download/i }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe(fileName)
    const downloadPath = await download.path()
    if (!downloadPath) {
      throw new Error("The document download has no file")
    }
    expect(await readFile(downloadPath)).toEqual(pdfBytes)

    await expectPageAccessible(
      page,
      "patient appointment with medical document",
    )
  })

  test("3 - upload validation rejects missing, wrong-type, mismatched, and oversized files", async ({
    page,
  }) => {
    await loginAs(page, "patient")
    await page.goto(`/patient/appointments/${appointmentId}`)
    const main = page.getByRole("main")
    await expect(main.getByText("Medical Documents").first()).toBeVisible({
      timeout: 15_000,
    })

    const fileInput = page.locator(`#doc-file-${appointmentId}`)
    const uploadButton = page.getByRole("button", {
      name: /upload document/i,
    })

    // UI rejects a MIME type outside the allowed clinical formats.
    await fileInput.setInputFiles({
      name: `e2e-notes-${runId}.txt`,
      mimeType: "text/plain",
      buffer: Buffer.from("not an allowed clinical document"),
    })
    await uploadButton.click()
    await expect(page.getByText(/invalid file type/i).first()).toBeVisible({
      timeout: 15_000,
    })

    // UI rejects files over 10MB before sending them.
    const oversizedPdf = Buffer.concat([
      Buffer.from("%PDF-1.4\n"),
      Buffer.alloc(MAX_FILE_BYTES, 0x20),
    ])
    await fileInput.setInputFiles({
      name: `e2e-oversized-${runId}.pdf`,
      mimeType: "application/pdf",
      buffer: oversizedPdf,
    })
    await uploadButton.click()
    await expect(
      page.getByText(/file is too large\. max allowed size is 10mb/i).first(),
    ).toBeVisible({ timeout: 15_000 })

    // Server-side validation: missing file.
    const missingFile = await page.request.post("/api/documents", {
      multipart: { appointmentId, type: "OTHER" },
    })
    expect(missingFile.status()).toBe(400)
    const missingFileBody = (await missingFile.json()) as ApiErrorBody
    expect(missingFileBody.code).toBe("VALIDATION_ERROR")
    expect(missingFileBody.message).toMatch(/no file provided/i)

    // Server-side validation: claimed PDF content without PDF magic bytes.
    const mismatchedContent = await page.request.post("/api/documents", {
      multipart: {
        appointmentId,
        type: "LAB_RESULT",
        file: {
          name: `e2e-fake-${runId}.pdf`,
          mimeType: "application/pdf",
          buffer: Buffer.from("plain text masquerading as a PDF"),
        },
      },
    })
    expect(mismatchedContent.status()).toBe(400)
    const mismatchedBody = (await mismatchedContent.json()) as ApiErrorBody
    expect(mismatchedBody.code).toBe("VALIDATION_ERROR")
    expect(mismatchedBody.message).toMatch(/content does not match/i)

    // Server-side validation: unknown document type.
    const unknownType = await page.request.post("/api/documents", {
      multipart: {
        appointmentId,
        type: "NOT_A_DOCUMENT_TYPE",
        file: {
          name: fileName,
          mimeType: "application/pdf",
          buffer: pdfBytes,
        },
      },
    })
    expect(unknownType.status()).toBe(400)
    const unknownTypeBody = (await unknownType.json()) as ApiErrorBody
    expect(unknownTypeBody.code).toBe("VALIDATION_ERROR")
    expect(unknownTypeBody.message).toMatch(/validation failed/i)
    expect(JSON.stringify(unknownTypeBody.details)).toContain("type")

    // Server-side validation: oversized file bypassing the browser guard.
    const oversized = await page.request.post("/api/documents", {
      multipart: {
        appointmentId,
        type: "OTHER",
        file: {
          name: `e2e-oversized-${runId}.pdf`,
          mimeType: "application/pdf",
          buffer: oversizedPdf,
        },
      },
    })
    expect(oversized.status()).toBe(413)
    const oversizedBody = (await oversized.json()) as ApiErrorBody
    expect(oversizedBody).toMatchObject({
      statusCode: 413,
      code: "VALIDATION_ERROR",
    })
    expect(oversizedBody.message).toMatch(/file too large/i)

    // None of the rejected attempts created a document row.
    const docs = await trpcGet<MedicalDocument[]>(
      page.request,
      "documents.byAppointment",
      { appointmentId },
    )
    expect(docs.map((doc) => doc.id)).toEqual([documentId])
  })

  test("4 - the assigned doctor sees and downloads the document", async ({
    page,
  }) => {
    await loginAs(page, "doctor")

    const docs = await trpcGet<MedicalDocument[]>(
      page.request,
      "documents.byAppointment",
      { appointmentId },
    )
    expect(
      docs.find((doc) => doc.id === documentId && doc.fileName === fileName),
    ).toBeDefined()

    await page.goto(`/doctor/consultations/${appointmentId}`)
    const main = page.getByRole("main")
    await expect(main.getByText("Medical Documents").first()).toBeVisible({
      timeout: 15_000,
    })

    const row = page.locator("li").filter({ hasText: fileName })
    await expect(row).toHaveCount(1, { timeout: 15_000 })
    await expect(row).toContainText("Lab Result")

    const downloadPromise = page.waitForEvent("download", {
      timeout: 20_000,
    })
    await row.getByRole("button", { name: /download/i }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe(fileName)
    const downloadPath = await download.path()
    if (!downloadPath) {
      throw new Error("The doctor document download has no file")
    }
    expect(await readFile(downloadPath)).toEqual(pdfBytes)

    await expectPageAccessible(
      page,
      "doctor consultation with medical document",
    )
  })

  test("5 - another patient is denied list, download, upload, and page access", async ({
    page,
  }) => {
    await loginAsOtherPatient(page)

    const ownDocs = await trpcGet<MedicalDocument[]>(
      page.request,
      "documents.mine",
    )
    expect(ownDocs.some((doc) => doc.id === documentId)).toBe(false)

    const input = encodeURIComponent(JSON.stringify({ appointmentId }))
    const listResponse = await page.request.get(
      `/api/trpc/documents.byAppointment?input=${input}`,
    )
    expect(listResponse.status()).toBe(403)
    const listBody = (await listResponse.json()) as TrpcErrorBody
    expect(listBody.error?.message).toMatch(/do not have access/i)
    expect(listBody.error?.data?.code).toBe("FORBIDDEN")

    const fileResponse = await page.request.get(
      `/api/documents/${documentId}/file`,
    )
    expect(fileResponse.status()).toBe(403)
    const fileBody = (await fileResponse.json()) as ApiErrorBody
    expect(fileBody).toMatchObject({ statusCode: 403, code: "FORBIDDEN" })
    expect(fileBody.message).toMatch(/do not have access/i)

    const uploadResponse = await page.request.post("/api/documents", {
      multipart: {
        appointmentId,
        type: "OTHER",
        file: {
          name: `e2e-intruder-${runId}.pdf`,
          mimeType: "application/pdf",
          buffer: pdfBytes,
        },
      },
    })
    expect(uploadResponse.status()).toBe(403)
    const uploadBody = (await uploadResponse.json()) as ApiErrorBody
    expect(uploadBody).toMatchObject({ statusCode: 403, code: "FORBIDDEN" })
    expect(uploadBody.message).toMatch(/do not have access/i)

    await page.goto(`/patient/appointments/${appointmentId}`)
    const alert = page
      .getByRole("alert")
      .filter({ hasText: /failed to retrieve appointment/i })
    await expect(alert).toBeVisible({ timeout: 15_000 })
    await expect(alert).toContainText(/not your appointment/i)
    await expect(page.getByText(fileName)).toHaveCount(0)
  })
})
