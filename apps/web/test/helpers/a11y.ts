import axe, { type ElementContext, type RunOptions } from "axe-core"

type AxeResult = axe.Result
type AxeNode = axe.NodeResult

/**
 * WCAG 2.0/2.1 A+AA rule set. The "best-practice" tag is intentionally left
 * out: it flags opinionated rules (e.g. landmark-one-main) that are not
 * conformance requirements.
 */
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

export type A11yViolation = {
  id: string
  impact: string | null
  help: string
  nodes: Array<{ target: string[]; html: string; failureSummary?: string }>
}

/** Run axe against the given DOM subtree (defaults to the whole document). */
export async function runAxe(
  context?: ElementContext,
  options?: RunOptions,
): Promise<A11yViolation[]> {
  const results = await axe.run(context ?? document, {
    runOnly: { type: "tag", values: AXE_TAGS },
    ...options,
  })
  return results.violations.map((violation: AxeResult) => ({
    id: violation.id,
    impact: violation.impact ?? null,
    help: violation.help,
    nodes: violation.nodes.map((node: AxeNode) => ({
      target: node.target.map(String),
      html: node.html,
      failureSummary: node.failureSummary,
    })),
  }))
}

/** Compact, human-readable summary used in assertion messages. */
export function formatViolations(violations: A11yViolation[]): string {
  return violations
    .map((violation) => {
      const nodes = violation.nodes
        .map((node) => `    - ${node.target.join(" ")}\n      ${node.html}`)
        .join("\n")
      return `[${violation.impact ?? "unknown"}] ${violation.id}: ${violation.help}\n${nodes}`
    })
    .join("\n\n")
}
