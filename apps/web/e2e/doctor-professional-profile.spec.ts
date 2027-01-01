import { expect, test } from "@playwright/test"
import {
  createFixtureDoctor,
  deleteAuditLogsForUser,
  deleteFixtureUsers,
  getAuditLogsForUser,
  getDoctorProfileByUserId,
  getUserById,
  uniqueToken,
} from "./db-fixtures"
import { E2E_TWO_FACTOR_SECRET, loginAsFixtureUser, trpcGet } from "./helpers"

/**
 * Doctor professional profile E2E coverage (SRS F-DOCTOR-02).
 *
 * A disposable doctor fixture is seeded with TOTP 2FA (doctoral accounts are
 * forced through 2FA). The doctor signs in with TOTP, updates editable
 * practice details, updates their display name/avatar, and verifies the
 * persisted values across a reload, the tRPC API, and the database.
 */

type DoctorProfileResponse = {
  specialty: string
  bio: string | null
  clinicAddress: string | null
  pricePerVisit: number
  prcLicenseNumber: string
  isApproved: boolean
}

test.describe("Doctor professional profile (F-DOCTOR-02)", () => {
  const token = uniqueToken("doctor-profile")
  const email = `${token}@example.com`
  const password = "Fixture123!"
  const name = `Dr. E2E ${token}`

  let userId = ""
  let prcLicenseNumber = ""

  test.afterAll(async () => {
    if (userId) {
      await deleteAuditLogsForUser(userId, [email])
      await deleteFixtureUsers([userId])
    }
  })

  test("updates practice details, display name, and avatar persistently", async ({
    page,
  }) => {
    const fixture = await createFixtureDoctor({
      token,
      email,
      name,
      twoFactorSecret: E2E_TWO_FACTOR_SECRET,
    })
    userId = fixture.user.id
    prcLicenseNumber = fixture.profile.prcLicenseNumber

    const clinicAddress = `456 Care Center, Cebu City (${token})`
    const pricePerVisit = "1234.56"
    const bio = `Board-certified specialist with a patient-first approach. ${token}`
    const firstName = `Maria${token.slice(-3)}`
    const middleName = "Clara"
    const lastName = `Reyes${token.slice(-3)}`

    await loginAsFixtureUser(
      page,
      { email, password },
      {
        expectedUrl: /\/doctor\/dashboard/,
        twoFactorSecret: E2E_TWO_FACTOR_SECRET,
      },
    )

    await page.goto("/doctor/settings/professional")
    await expect(
      page.getByRole("main").getByText("Professional Information").first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(
      page.getByText(/pending admin verification/i).first(),
    ).toBeVisible()

    // License fields are admin-managed read-only values.
    await expect(page.locator("#prcLicenseNumber")).toBeDisabled()
    await expect(page.locator("#prcLicenseNumber")).toHaveValue(
      prcLicenseNumber,
    )
    await expect(page.locator("#prcLicenseExpiry")).toBeDisabled()
    await expect(page.locator("#philhealthAccreditation")).toBeDisabled()
    await expect(page.locator("#pdeaS2License")).toBeDisabled()

    await page.locator("#specialty").click()
    await page.getByRole("option", { name: "Cardiology", exact: true }).click()
    await page.locator("#clinicAddress").fill(clinicAddress)
    await page.locator("#pricePerVisit").fill(pricePerVisit)
    await page.locator("#bio").fill(bio)
    await page.getByRole("button", { name: "Save Professional Info" }).click()
    await expect(
      page.getByText("Professional info saved!").first(),
    ).toBeVisible({ timeout: 15_000 })

    await page.reload()
    await expect(
      page.getByRole("main").getByText("Professional Information").first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.locator("#specialty")).toContainText("Cardiology")
    await expect(page.locator("#clinicAddress")).toHaveValue(clinicAddress)
    await expect(page.locator("#pricePerVisit")).toHaveValue(pricePerVisit)
    await expect(page.locator("#bio")).toHaveValue(bio)

    const apiProfile = await trpcGet<DoctorProfileResponse>(
      page.request,
      "doctors.myProfile",
    )
    expect(apiProfile.specialty).toBe("Cardiology")
    expect(apiProfile.clinicAddress).toBe(clinicAddress)
    expect(apiProfile.bio).toBe(bio)
    expect(apiProfile.pricePerVisit).toBe(1234.56)
    expect(apiProfile.prcLicenseNumber).toBe(prcLicenseNumber)
    expect(apiProfile.isApproved).toBe(false)

    const dbProfile = await getDoctorProfileByUserId(userId)
    expect(dbProfile?.specialty).toBe("Cardiology")
    expect(dbProfile?.clinicAddress).toBe(clinicAddress)
    expect(dbProfile?.bio).toBe(bio)
    expect(Number(dbProfile?.pricePerVisit)).toBe(1234.56)

    // Display name and profile picture are updated on the profile page.
    await page.goto("/doctor/settings/profile")
    await expect(page.locator("#firstName")).toBeVisible({ timeout: 15_000 })
    await page.locator("#firstName").fill(firstName)
    await page.locator("#middleName").fill(middleName)
    await page.locator("#lastName").fill(lastName)
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await expect(page.getByText("Profile updated!").first()).toBeVisible({
      timeout: 15_000,
    })
    await page.locator('button:has(img[alt="Robo"])').click()
    await expect
      .poll(async () => (await getUserById(userId))?.image)
      .toContain("seed=Robo")

    await page.reload()
    await expect(page.locator("#firstName")).toHaveValue(firstName, {
      timeout: 15_000,
    })
    await expect(page.locator("#middleName")).toHaveValue(middleName)
    await expect(page.locator("#lastName")).toHaveValue(lastName)
    await expect(page.getByAltText("Avatar")).toHaveAttribute(
      "src",
      /seed=Robo/,
    )

    const updatedUser = await getUserById(userId)
    expect(updatedUser?.name).toBe(`${firstName} ${middleName} ${lastName}`)
    expect(updatedUser?.firstName).toBe(firstName)
    expect(updatedUser?.middleName).toBe(middleName)
    expect(updatedUser?.lastName).toBe(lastName)
    expect(updatedUser?.image).toContain("seed=Robo")

    const logs = await getAuditLogsForUser(userId, [email])
    expect(logs.map((log) => log.action)).toContain("Updated profile")
  })
})
