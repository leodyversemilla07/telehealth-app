import { fireEvent, render, screen } from "@testing-library/react"
import { SidebarProvider } from "@workspace/ui/components/sidebar"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  usePathname: () => "/patient/dashboard",
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock("next/image", () => ({
  default: ({ alt }: { alt?: string }) => (
    <span aria-label={alt ?? ""} role="img" />
  ),
}))

function renderWithSidebar(ui: ReactNode) {
  return render(<SidebarProvider>{ui}</SidebarProvider>)
}

function expectNavLink(name: string) {
  if (screen.queryByRole("link", { name })) return

  const parentByChild: Record<string, string> = {
    "Book Appointment": "Appointments",
    Schedule: "Consultations",
    Messages: "Patients",
    Doctors: "Users",
    Payments: "Users",
    "Audit Logs": "Users",
  }
  const parent = parentByChild[name]
  if (parent) {
    fireEvent.click(screen.getByRole("button", { name: `Toggle ${parent}` }))
  }

  expect(screen.getByRole("link", { name })).toBeDefined()
}

const mockUser = {
  name: "Juan Dela Cruz",
  email: "juan@example.com",
  avatar: "/avatar.jpg",
}

describe("AppSidebar patient navigation", () => {
  it("renders overview and dashboard link", async () => {
    const { AppSidebar } = await import("@/components/app-sidebar")
    renderWithSidebar(<AppSidebar appRole="patient" user={mockUser} />)
    expect(screen.getByText("Overview")).toBeDefined()
    expectNavLink("Dashboard")
  })

  it("renders health tools and their links", async () => {
    const { AppSidebar } = await import("@/components/app-sidebar")
    renderWithSidebar(<AppSidebar appRole="patient" user={mockUser} />)
    expect(screen.getByText("Health Tools")).toBeDefined()
    expectNavLink("AI Symptom Checker")
    expectNavLink("Medical Records")
    expectNavLink("Prescriptions")
  })

  it("renders patient appointments, messages, and user details", async () => {
    const { AppSidebar } = await import("@/components/app-sidebar")
    renderWithSidebar(<AppSidebar appRole="patient" user={mockUser} />)
    expectNavLink("Book Appointment")
    expectNavLink("Appointments")
    expectNavLink("Messages")
    expect(screen.getByText("Juan Dela Cruz")).toBeDefined()
    expect(screen.getByText("juan@example.com")).toBeDefined()
  })
})

describe("AppSidebar doctor navigation", () => {
  it("renders practice and patient care navigation", async () => {
    const { AppSidebar } = await import("@/components/app-sidebar")
    renderWithSidebar(<AppSidebar appRole="doctor" user={mockUser} />)
    expect(screen.getByText("Practice")).toBeDefined()
    expect(screen.getByText("Patient Care")).toBeDefined()
    expectNavLink("Dashboard")
    expectNavLink("Patients")
    expectNavLink("Messages")
  })

  it("renders consultation links and user details", async () => {
    const { AppSidebar } = await import("@/components/app-sidebar")
    renderWithSidebar(<AppSidebar appRole="doctor" user={mockUser} />)
    expectNavLink("Consultations")
    expectNavLink("Schedule")
    expect(screen.getByText("Juan Dela Cruz")).toBeDefined()
    expect(screen.getByText("juan@example.com")).toBeDefined()
  })
})

describe("AppSidebar admin navigation", () => {
  it("renders overview and management navigation", async () => {
    const { AppSidebar } = await import("@/components/app-sidebar")
    renderWithSidebar(<AppSidebar appRole="admin" user={mockUser} />)
    expect(screen.getByText("Overview")).toBeDefined()
    expect(screen.getByText("Management")).toBeDefined()
    expectNavLink("Dashboard")
    expectNavLink("Reports")
    expectNavLink("Users")
    expectNavLink("Doctors")
    expectNavLink("Audit Logs")
  })

  it("renders user details and secondary links", async () => {
    const { AppSidebar } = await import("@/components/app-sidebar")
    renderWithSidebar(<AppSidebar appRole="admin" user={mockUser} />)
    expect(screen.getByText("Juan Dela Cruz")).toBeDefined()
    expectNavLink("Support")
    expectNavLink("Feedback")
  })
})
