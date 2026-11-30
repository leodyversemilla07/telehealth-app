import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const globalsPath = path.resolve(
  process.cwd(),
  "../../packages/ui/src/styles/globals.css",
)

describe("reduced motion", () => {
  const css = readFileSync(globalsPath, "utf8")

  it("honours prefers-reduced-motion for animations and transitions", () => {
    // WCAG 2.3.3 Animation from Interactions: the operating-system
    // preference has to win over the component animations.
    const block = css.match(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*{([\s\S]*?)\n}/,
    )
    expect(block).not.toBeNull()

    const body = block?.[1] ?? ""
    expect(body).toContain("animation-duration: 0.01ms !important")
    expect(body).toContain("animation-iteration-count: 1 !important")
    expect(body).toContain("transition-duration: 0.01ms !important")
    expect(body).toContain("scroll-behavior: auto !important")
  })

  it("shows the scroll-reveal sections immediately instead of leaving them hidden", () => {
    const block = css.match(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*{([\s\S]*?)\n}/,
    )
    const body = block?.[1] ?? ""
    expect(body).toContain(".reveal-on-scroll")
    expect(body).toContain("opacity: 1")
    expect(body).toContain("transition: none")
  })
})
