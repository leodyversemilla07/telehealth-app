import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { PasswordInput } from "@/components/password-input"

describe("PasswordInput", () => {
  it("keeps the show/hide toggle in the tab order", () => {
    render(<PasswordInput aria-label="Password" />)

    const toggle = screen.getByRole("button", { name: "Show password" })
    // WCAG 2.1.1 Keyboard (Level A): the control must be reachable without
    // a pointer. A negative tabIndex takes it out of the tab order.
    expect(toggle.getAttribute("tabindex")).toBeNull()
    expect(toggle.hasAttribute("disabled")).toBe(false)
  })

  it("toggles the input type and the accessible name", async () => {
    const user = userEvent.setup()
    render(<PasswordInput aria-label="Password" />)

    const input = screen.getByLabelText("Password")
    expect(input).toHaveAttribute("type", "password")

    await user.click(screen.getByRole("button", { name: "Show password" }))
    expect(input).toHaveAttribute("type", "text")
    expect(screen.getByRole("button", { name: "Hide password" })).toBeDefined()

    await user.click(screen.getByRole("button", { name: "Hide password" }))
    expect(input).toHaveAttribute("type", "password")
  })

  it("does not submit the form when the toggle is used", () => {
    render(
      <form onSubmit={(event) => event.preventDefault()}>
        <PasswordInput aria-label="Password" />
      </form>,
    )

    const toggle = screen.getByRole("button", { name: "Show password" })
    expect(toggle).toHaveAttribute("type", "button")
  })
})
