import AxeBuilder from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"
import { loginAs, type Role } from "./helpers"

/**
 * Automated accessibility gate (axe-core in a real browser).
 *
 * This is the only place where the rules jsdom cannot judge (colour
 * contrast, focus visibility, target size) are evaluated, so it complements
 * the component-level checks in apps/web/test/a11y-*.test.tsx.
 *
 * Gate policy: serious and critical WCAG 2.x A/AA violations fail the
 * build. Moderate/minor violations are reported but do not fail the run —
 * they are tracked as backlog rather than blocking releases.
 */

/** WCAG 2.0/2.1 A+AA. "best-practice" is opinionated, not conformance. */
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

type AxeViolation = {
  id: string
  impact: string | null
  help: string
  nodes: Array<{ target: string[]; html: string }>
}

function formatViolations(violations: AxeViolation[]): string {
  return violations
    .map((violation) => {
      const nodes = violation.nodes
        .map((node) => `    - ${node.target.join(" ")}\n      ${node.html}`)
        .join("\n")
      return `[${violation.impact ?? "unknown"}] ${violation.id}: ${violation.help}\n${nodes}`
    })
    .join("\n\n")
}

async function analyze(page: Page): Promise<AxeViolation[]> {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
  return results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact ?? null,
    help: violation.help,
    nodes: violation.nodes.map((node) => ({
      target: node.target.map(String),
      html: node.html,
    })),
  }))
}

/** Wait until the client-side data for the page has settled. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle")
  await expect(page.getByRole("main")).toBeVisible()
  // Give React Query a tick to flush the last render.
  await page.waitForTimeout(250)
}

async function expectAccessible(page: Page, label: string): Promise<void> {
  const violations = await analyze(page)
  const blocking = violations.filter(
    (violation) =>
      violation.impact === "serious" || violation.impact === "critical",
  )
  const advisory = violations.filter(
    (violation) =>
      violation.impact !== "serious" && violation.impact !== "critical",
  )

  if (advisory.length > 0) {
    // Surface the remaining findings without failing the gate.
    console.warn(
      `[a11y] ${label}: ${advisory.length} moderate/minor violation(s)\n${formatViolations(advisory)}`,
    )
  }

  expect(
    formatViolations(blocking),
    `${label} has ${blocking.length} serious/critical accessibility violation(s)`,
  ).toBe("")
}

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
      await expectAccessible(page, label)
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
        await expectAccessible(page, `${label} (${path})`)
      }
    })
  }
})
