import { expect, test } from "@playwright/test"
import { expectPageAccessible, settle } from "./a11y"
import { loginAs, type Role, trpcGet } from "./helpers"

/**
 * Automated accessibility gate (axe-core in a real browser).
 *
 * This is the only place where the rules jsdom cannot judge (colour
 * contrast, focus visibility, target size) are evaluated, so it complements
 * the component-level checks in apps/web/test/a11y-*.test.tsx.
 */

const PUBLIC_PAGES = [
  { path: "/", label: "landing page" },
  { path: "/sign-in", label: "sign-in page" },
  { path: "/sign-up", label: "sign-up page" },
  { path: "/forgot-password", label: "forgot-password page" },
  { path: "/reset-password", label: "reset-password page" },
  { path: "/about", label: "about page" },
  { path: "/faq", label: "faq page" },
  { path: "/how-it-works", label: "how-it-works page" },
  { path: "/privacy", label: "privacy page" },
  { path: "/terms", label: "terms page" },
  { path: "/specialties", label: "specialties page" },
  { path: "/doctors", label: "doctors directory" },
]

const AUTHENTICATED_PAGES: Array<{
  role: Role
  path: string
  label: string
}> = [
  { role: "patient", path: "/patient/dashboard", label: "patient dashboard" },
  {
    role: "patient",
    path: "/patient/appointments",
    label: "patient appointments",
  },
  {
    role: "patient",
    path: "/patient/appointments/book",
    label: "appointment booking",
  },
  {
    role: "patient",
    path: "/patient/appointments/seed-appointment-1",
    label: "patient appointment detail",
  },
  { role: "patient", path: "/patient/chat", label: "patient chat" },
  { role: "patient", path: "/patient/symptoms", label: "symptom checker" },
  { role: "patient", path: "/patient/payments", label: "patient payments" },
  { role: "patient", path: "/patient/records", label: "patient records" },
  {
    role: "patient",
    path: "/patient/prescriptions",
    label: "patient prescriptions",
  },
  {
    role: "patient",
    path: "/patient/settings/profile",
    label: "patient profile settings",
  },
  {
    role: "patient",
    path: "/patient/settings/health",
    label: "patient health settings",
  },
  {
    role: "patient",
    path: "/patient/settings/privacy",
    label: "patient privacy settings",
  },
  {
    role: "patient",
    path: "/patient/settings/notifications",
    label: "patient notification settings",
  },
  {
    role: "patient",
    path: "/patient/settings/alerts",
    label: "patient security alerts",
  },
  {
    role: "patient",
    path: "/patient/settings/password",
    label: "patient password settings",
  },
  {
    role: "patient",
    path: "/patient/settings/two-factor",
    label: "patient two-factor settings",
  },
  {
    role: "patient",
    path: "/patient/settings/sessions",
    label: "patient session settings",
  },
  {
    role: "patient",
    path: "/patient/settings/appearance",
    label: "patient appearance settings",
  },
  { role: "doctor", path: "/doctor/dashboard", label: "doctor dashboard" },
  { role: "doctor", path: "/doctor/register", label: "doctor registration" },
  { role: "doctor", path: "/doctor/patients", label: "doctor patients" },
  {
    role: "doctor",
    path: "/doctor/consultations",
    label: "doctor consultations",
  },
  {
    role: "doctor",
    path: "/doctor/consultations/seed-appointment-1",
    label: "doctor consultation detail",
  },
  { role: "doctor", path: "/doctor/records", label: "doctor records" },
  { role: "doctor", path: "/doctor/chat", label: "doctor chat" },
  { role: "doctor", path: "/doctor/schedule", label: "doctor schedule" },
  {
    role: "doctor",
    path: "/doctor/settings/profile",
    label: "doctor profile settings",
  },
  {
    role: "doctor",
    path: "/doctor/settings/professional",
    label: "doctor professional settings",
  },
  {
    role: "doctor",
    path: "/doctor/settings/privacy",
    label: "doctor privacy settings",
  },
  {
    role: "doctor",
    path: "/doctor/settings/notifications",
    label: "doctor notification settings",
  },
  {
    role: "doctor",
    path: "/doctor/settings/alerts",
    label: "doctor security alerts",
  },
  {
    role: "doctor",
    path: "/doctor/settings/password",
    label: "doctor password settings",
  },
  {
    role: "doctor",
    path: "/doctor/settings/two-factor",
    label: "doctor two-factor settings",
  },
  {
    role: "doctor",
    path: "/doctor/settings/sessions",
    label: "doctor session settings",
  },
  {
    role: "doctor",
    path: "/doctor/settings/appearance",
    label: "doctor appearance settings",
  },
  { role: "admin", path: "/admin/dashboard", label: "admin dashboard" },
  { role: "admin", path: "/admin/users", label: "admin users" },
  { role: "admin", path: "/admin/doctors", label: "admin doctors" },
  { role: "admin", path: "/admin/audit-logs", label: "admin audit logs" },
  { role: "admin", path: "/admin/reports", label: "admin reports" },
  { role: "admin", path: "/admin/payments", label: "admin payments" },
  {
    role: "admin",
    path: "/admin/settings/profile",
    label: "admin profile settings",
  },
  {
    role: "admin",
    path: "/admin/settings/privacy",
    label: "admin privacy settings",
  },
  {
    role: "admin",
    path: "/admin/settings/notifications",
    label: "admin notification settings",
  },
  {
    role: "admin",
    path: "/admin/settings/alerts",
    label: "admin security alerts",
  },
  {
    role: "admin",
    path: "/admin/settings/password",
    label: "admin password settings",
  },
  {
    role: "admin",
    path: "/admin/settings/two-factor",
    label: "admin two-factor settings",
  },
  {
    role: "admin",
    path: "/admin/settings/sessions",
    label: "admin session settings",
  },
  {
    role: "admin",
    path: "/admin/settings/appearance",
    label: "admin appearance settings",
  },
]

test.describe("accessibility (axe)", () => {
  for (const { path, label } of PUBLIC_PAGES) {
    test(`${label} has no serious accessibility violations`, async ({
      page,
    }) => {
      await page.goto(path)
      await settle(page)
      await expectPageAccessible(page, label)
    })
  }

  // One login per role, then every page of that role in the same session.
  for (const role of ["patient", "doctor", "admin"] as const) {
    test(`${role} pages have no serious accessibility violations`, async ({
      page,
    }) => {
      // Each test scans every route for a role; in local dev mode Next.js
      // compiles those routes on demand, which can exceed the default 30s.
      test.setTimeout(240_000)
      await loginAs(page, role)
      for (const { path, label } of AUTHENTICATED_PAGES.filter(
        (entry) => entry.role === role,
      )) {
        await page.goto(path)
        await settle(page)
        await expectPageAccessible(page, `${label} (${path})`)
      }

      if (role === "doctor") {
        // The patient detail route needs a real patient id. The seeded
        // appointment puts Alice in the doctor's patient list.
        const { items } = await trpcGet<{ items: Array<{ id: string }> }>(
          page.request,
          "records.doctorPatients",
          {},
        )
        const patient = items[0]
        expect(
          patient,
          "the seeded appointment provides a patient",
        ).toBeDefined()
        const path = `/doctor/patients/${patient?.id}`
        await page.goto(path)
        await settle(page)
        await expectPageAccessible(page, `doctor patient detail (${path})`)
      }
    })
  }
})
