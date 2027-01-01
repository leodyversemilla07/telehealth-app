import { expect, type Page, test } from "@playwright/test"
import {
  createFixturePatient,
  deleteAuditLogsForUser,
  deleteFixtureUsers,
  getAuditLogsForUser,
  getPatientProfileByUserId,
  getUserById,
  uniqueToken,
} from "./db-fixtures"
import { loginAsFixtureUser, trpcGet } from "./helpers"

/**
 * Patient profile and health information E2E coverage (SRS F-PATIENT-01..04).
 *
 * Each run seeds a disposable patient with initial personal and health data,
 * updates the profile through the settings UI, and verifies persistence via a
 * reload, the tRPC API, and the database. The fixture patient and its audit
 * rows are removed in `afterAll`.
 */

type PatientMe = {
  dob: unknown
  sex: string | null
  phone: string | null
  address: string | null
  philhealthNumber: string | null
  weight: number | null
  height: number | null
  medicalHistory: {
    allergies?: string[]
    conditions?: string[]
    medications?: string[]
  } | null
  user: {
    name: string | null
    firstName: string | null
    middleName: string | null
    lastName: string | null
    email: string
    image: string | null
  }
}

async function pickBirthday(page: Page, isoDate: string) {
  const [year, month] = isoDate.split("-")
  if (!year || !month) throw new Error(`Invalid ISO date: ${isoDate}`)
  await page.locator("#dob").click()
  await page
    .locator('select[aria-label="Month"]')
    .selectOption(String(Number(month)))
  await page.locator('select[aria-label="Year"]').selectOption(year)
  await page
    .locator(`td[role="gridcell"][data-value="${isoDate}"]:not([data-outside])`)
    .click()
}

test.describe("Patient profile and health information (F-PATIENT-01..04)", () => {
  const token = uniqueToken("patient-profile")
  const email = `${token}@example.com`
  const password = "Fixture123!"
  const initialName = `E2E Profile ${token}`

  let patientId = ""

  test.beforeAll(async () => {
    const patient = await createFixturePatient({
      email,
      name: initialName,
      password,
      dob: new Date("1990-01-15T00:00:00.000Z"),
      sex: "male",
      phone: "+63 900 000 0001",
      address: "Initial Address",
      philhealthNumber: "INITIAL-001",
      weight: 70,
      height: 175,
      medicalHistory: {
        allergies: ["Penicillin"],
        conditions: ["Asthma"],
        medications: ["Albuterol"],
      },
    })
    patientId = patient.id
  })

  test.afterAll(async () => {
    if (patientId) {
      await deleteAuditLogsForUser(patientId, [email])
      await deleteFixtureUsers([patientId])
    }
  })

  test("renders seeded profile details and persists profile updates", async ({
    page,
  }) => {
    const firstName = `Liza${token.slice(-4)}`
    const middleName = "Reyes"
    const lastName = `Santos${token.slice(-3)}`
    const newPhone = `+63 917 ${String(Date.now()).slice(-3)} 4567`
    const newAddress = `123 Medical Plaza, Makati City (${token})`
    const newPhilhealth = `PH-${token}`
    const birthday = "1992-08-17"

    await loginAsFixtureUser(page, { email, password })
    await page.goto("/patient/settings/profile")

    await expect(
      page.getByRole("main").getByText("Profile", { exact: true }).first(),
    ).toBeVisible({ timeout: 15_000 })

    // Seeded personal details render (F-PATIENT-03).
    await expect(page.locator("#phone")).toHaveValue("+63 900 000 0001")
    await expect(page.locator("#address")).toHaveValue("Initial Address")
    await expect(page.locator("#philhealth")).toHaveValue("INITIAL-001")
    await expect(page.locator("#dob")).toContainText("1990")
    await expect(page.locator("#sex")).toContainText("Male")

    // Name + avatar preset updates (F-PATIENT-01 / F-PATIENT-04).
    await page.locator("#firstName").fill(firstName)
    await page.locator("#middleName").fill(middleName)
    await page.locator("#lastName").fill(lastName)
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await expect(page.getByText("Profile updated!").first()).toBeVisible({
      timeout: 15_000,
    })

    await page.locator('button:has(img[alt="Aneka"])').click()
    await expect
      .poll(async () => (await getUserById(patientId))?.image)
      .toContain("seed=Aneka")

    // Personal details update with DatePicker + Select (F-PATIENT-01).
    await pickBirthday(page, birthday)
    await page.locator("#sex").click()
    await page.getByRole("option", { name: "Female", exact: true }).click()
    await page.locator("#phone").fill(newPhone)
    await page.locator("#address").fill(newAddress)
    await page.locator("#philhealth").fill(newPhilhealth)
    await page.getByRole("button", { name: "Save Personal Details" }).click()
    await expect(page.getByText("Personal details saved!").first()).toBeVisible(
      { timeout: 15_000 },
    )

    // Everything survives a hard reload (F-PATIENT-04).
    await page.reload()
    await expect(
      page.getByRole("main").getByText("Profile", { exact: true }).first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.locator("#firstName")).toHaveValue(firstName)
    await expect(page.locator("#middleName")).toHaveValue(middleName)
    await expect(page.locator("#lastName")).toHaveValue(lastName)
    await expect(page.getByAltText("Avatar")).toHaveAttribute(
      "src",
      /seed=Aneka/,
    )
    await expect(page.locator("#dob")).toContainText("1992")
    await expect(page.locator("#sex")).toContainText("Female")
    await expect(page.locator("#phone")).toHaveValue(newPhone)
    await expect(page.locator("#address")).toHaveValue(newAddress)
    await expect(page.locator("#philhealth")).toHaveValue(newPhilhealth)

    // The tRPC API reflects the saved profile.
    const usersMe = await trpcGet<{
      user: { name: string; image: string | null }
    }>(page.request, "users.me")
    const expectedName = `${firstName} ${middleName} ${lastName}`
    expect(usersMe.user.name).toBe(expectedName)
    expect(usersMe.user.image).toContain("seed=Aneka")

    const patientMe = await trpcGet<PatientMe>(page.request, "patients.me")
    expect(JSON.stringify(patientMe.dob)).toContain(birthday)
    expect(patientMe.sex).toBe("female")
    expect(patientMe.phone).toBe(newPhone)
    expect(patientMe.address).toBe(newAddress)
    expect(patientMe.philhealthNumber).toBe(newPhilhealth)
    expect(patientMe.user.firstName).toBe(firstName)
    expect(patientMe.user.middleName).toBe(middleName)
    expect(patientMe.user.lastName).toBe(lastName)
    expect(patientMe.user.image).toContain("seed=Aneka")

    // Direct DB rows match, and the update was audited.
    const dbProfile = await getPatientProfileByUserId(patientId)
    expect(dbProfile?.dob?.toISOString().slice(0, 10)).toBe(birthday)
    expect(dbProfile?.sex).toBe("female")
    expect(dbProfile?.phone).toBe(newPhone)
    expect(dbProfile?.address).toBe(newAddress)
    expect(dbProfile?.philhealthNumber).toBe(newPhilhealth)

    const dbUser = await getUserById(patientId)
    expect(dbUser?.firstName).toBe(firstName)
    expect(dbUser?.middleName).toBe(middleName)
    expect(dbUser?.lastName).toBe(lastName)
    expect(dbUser?.name).toBe(expectedName)
    expect(dbUser?.image).toContain("seed=Aneka")

    const logs = await getAuditLogsForUser(patientId, [email])
    expect(logs.map((log) => log.action)).toContain("Updated profile")
  })

  test("saves and reloads medical history and physical stats", async ({
    page,
  }) => {
    const weight = "68.5"
    const height = "171.5"
    const allergies = "Latex, Sulfa"
    const conditions = `Migraine ${token}`
    const medications = `Ibuprofen, Vitamin D`

    await loginAsFixtureUser(page, { email, password })
    await page.goto("/patient/settings/health")
    await expect(
      page.getByRole("main").getByText("Health Information").first(),
    ).toBeVisible({ timeout: 15_000 })

    // Seeded health information is displayed (F-PATIENT-03).
    await expect(page.locator("#weight")).toHaveValue("70")
    await expect(page.locator("#height")).toHaveValue("175")
    await expect(page.locator("#allergies")).toHaveValue("Penicillin")
    await expect(page.locator("#conditions")).toHaveValue("Asthma")
    await expect(page.locator("#medications")).toHaveValue("Albuterol")

    await page.locator("#weight").fill(weight)
    await page.locator("#height").fill(height)
    await page.locator("#allergies").fill(allergies)
    await page.locator("#conditions").fill(conditions)
    await page.locator("#medications").fill(medications)
    await page.getByRole("button", { name: "Save Health Info" }).click()
    await expect(page.getByText("Health info saved!").first()).toBeVisible({
      timeout: 15_000,
    })

    // Reload keeps the saved values (F-PATIENT-02 / F-PATIENT-04).
    await page.reload()
    await expect(
      page.getByRole("main").getByText("Health Information").first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.locator("#weight")).toHaveValue(weight)
    await expect(page.locator("#height")).toHaveValue(height)
    await expect(page.locator("#allergies")).toHaveValue(allergies)
    await expect(page.locator("#conditions")).toHaveValue(conditions)
    await expect(page.locator("#medications")).toHaveValue(medications)

    const patientMe = await trpcGet<PatientMe>(page.request, "patients.me")
    expect(patientMe.weight).toBe(68.5)
    expect(patientMe.height).toBe(171.5)
    expect(patientMe.medicalHistory).toEqual({
      allergies: ["Latex", "Sulfa"],
      conditions: [`Migraine ${token}`],
      medications: ["Ibuprofen", "Vitamin D"],
    })

    const dbProfile = await getPatientProfileByUserId(patientId)
    expect(dbProfile?.weight).toBe(68.5)
    expect(dbProfile?.height).toBe(171.5)
    expect(dbProfile?.medicalHistory).toEqual({
      allergies: ["Latex", "Sulfa"],
      conditions: [`Migraine ${token}`],
      medications: ["Ibuprofen", "Vitamin D"],
    })
  })
})
