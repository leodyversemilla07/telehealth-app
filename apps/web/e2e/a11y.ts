import AxeBuilder from "@axe-core/playwright"
import { expect, type Page } from "@playwright/test"

/**
 * Shared Playwright accessibility helpers (axe-core in a real browser).
 *
 * Gate policy: serious and critical WCAG 2.x A/AA violations fail the test.
 * Moderate/minor violations are reported but do not fail the run — they are
 * tracked as backlog rather than blocking releases.
 */

/** WCAG 2.0/2.1 A+AA. "best-practice" is opinionated, not conformance. */
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

type AxeViolation = {
  id: string
  impact: string | null
  help: string
  nodes: Array<{ target: string[]; html: string }>
}

export function formatViolations(violations: AxeViolation[]): string {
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
export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle")
  await expect(page.getByRole("main")).toBeVisible()
  // Give React Query a tick to flush the last render.
  await page.waitForTimeout(250)
}

export async function expectPageAccessible(
  page: Page,
  label: string,
): Promise<void> {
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
