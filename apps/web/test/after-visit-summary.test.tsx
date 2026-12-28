import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { AfterVisitSummary } from "@/app/patient/appointments/[id]/_components/after-visit-summary"

describe("AfterVisitSummary", () => {
  it("shows the published instructions and links to booking with the same doctor", () => {
    render(
      <AfterVisitSummary
        instructions="Bring your test results to the next visit."
        followUpDate="2027-01-09"
        doctorId="doctor-1"
      />,
    )

    const summary = within(
      screen.getByRole("region", { name: "After-visit summary" }),
    )
    expect(
      summary.getByText("Bring your test results to the next visit."),
    ).toBeInTheDocument()
    expect(summary.getByText(/9 January 2027|January 9, 2027/)).toHaveAttribute(
      "datetime",
      "2027-01-09",
    )
    expect(
      summary.getByRole("link", { name: "Book follow-up" }),
    ).toHaveAttribute("href", "/patient/appointments/book?doctorId=doctor-1")
  })

  it("does not show a summary or booking action for older charts", () => {
    render(
      <AfterVisitSummary
        instructions={null}
        followUpDate={null}
        doctorId="doctor-1"
      />,
    )

    expect(screen.queryByRole("region")).not.toBeInTheDocument()
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
  })
})
