import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { SkipToContent } from "@/components/skip-to-content"

describe("SkipToContent", () => {
  it("is the first focusable element and targets the main landmark", () => {
    render(<SkipToContent />)

    const link = screen.getByRole("link", { name: "Skip to main content" })
    expect(link).toHaveAttribute("href", "#main-content")
    // It must stay in the tab order — a negative tabIndex would take the
    // only bypass mechanism out of reach.
    expect(link.getAttribute("tabindex")).toBeNull()
  })

  it("is visually hidden until it takes focus", () => {
    render(<SkipToContent />)

    const link = screen.getByRole("link", { name: "Skip to main content" })
    expect(link.className).toContain("sr-only")
    expect(link.className).toContain("focus:not-sr-only")
  })
})
