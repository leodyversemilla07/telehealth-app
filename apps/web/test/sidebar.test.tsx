import { render, screen } from "@testing-library/react"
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

// UI SDK tooltips keep their content mounted and hidden for accessibility, so
// nav items are asserted by their link role rather than raw text.
function expectNavLink(name: string) {
  expect(screen.getByRole("link", { name })).toBeDefined()
}

const mockUser = {
  name: "Juan Dela Cruz",
  email: "juan@example.com",
  avatar: "/avatar.jpg",
}

describe("SidebarPatient", () => {
  it("renders overview section with dashboard link", async () => {
    const { SidebarPatient } = await import("@/components/sidebar-patient")
    renderWithSidebar(<SidebarPatient user={mockUser} />)
    expect(screen.getByText("Overview")).toBeDefined()
    expectNavLink("Dashboard")
  })

  it("renders health tools section", async () => {
    const { SidebarPatient } = await import("@/components/sidebar-patient")
    renderWithSidebar(<SidebarPatient user={mockUser} />)
    expect(screen.getByText("Health Tools")).toBeDefined()
    expectNavLink("AI Symptom Checker")
    expectNavLink("Medical Records")
    expectNavLink("Prescriptions")
  })

  it("renders all overview items", async () => {
    const { SidebarPatient } = await import("@/components/sidebar-patient")
    renderWithSidebar(<SidebarPatient user={mockUser} />)
    expectNavLink("Book Appointment")
    expectNavLink("Appointments")
    expectNavLink("Messages")
  })

  it("renders user name and email in footer", async () => {
    const { SidebarPatient } = await import("@/components/sidebar-patient")
    renderWithSidebar(<SidebarPatient user={mockUser} />)
    expect(screen.getByText("Juan Dela Cruz")).toBeDefined()
    expect(screen.getByText("juan@example.com")).toBeDefined()
  })

  it("renders sidebar nav items", async () => {
    const { SidebarPatient } = await import("@/components/sidebar-patient")
    renderWithSidebar(<SidebarPatient user={mockUser} />)
    // Sidebar is hidden via CSS in jsdom; check that the DOM contains items
    expectNavLink("Dashboard")
    expectNavLink("Book Appointment")
  })
})

describe("SidebarDoctor", () => {
  it("renders practice section with dashboard link", async () => {
    const { SidebarDoctor } = await import("@/components/sidebar-doctor")
    renderWithSidebar(<SidebarDoctor user={mockUser} />)
    expect(screen.getByText("Practice")).toBeDefined()
    expectNavLink("Dashboard")
  })

  it("renders patient care section", async () => {
    const { SidebarDoctor } = await import("@/components/sidebar-doctor")
    renderWithSidebar(<SidebarDoctor user={mockUser} />)
    expect(screen.getByText("Patient Care")).toBeDefined()
    expectNavLink("Patients")
    expectNavLink("Messages")
  })

  it("renders practice items", async () => {
    const { SidebarDoctor } = await import("@/components/sidebar-doctor")
    renderWithSidebar(<SidebarDoctor user={mockUser} />)
    expectNavLink("Consultations")
    expectNavLink("Schedule")
  })

  it("renders user name in footer", async () => {
    const { SidebarDoctor } = await import("@/components/sidebar-doctor")
    renderWithSidebar(<SidebarDoctor user={mockUser} />)
    expect(screen.getByText("Juan Dela Cruz")).toBeDefined()
    expect(screen.getByText("juan@example.com")).toBeDefined()
  })
})

describe("SidebarAdmin", () => {
  it("renders overview section", async () => {
    const { SidebarAdmin } = await import("@/components/sidebar-admin")
    renderWithSidebar(<SidebarAdmin user={mockUser} />)
    expect(screen.getByText("Overview")).toBeDefined()
    expectNavLink("Dashboard")
    expectNavLink("Reports")
  })

  it("renders management section", async () => {
    const { SidebarAdmin } = await import("@/components/sidebar-admin")
    renderWithSidebar(<SidebarAdmin user={mockUser} />)
    expect(screen.getByText("Management")).toBeDefined()
    expectNavLink("Users")
    expectNavLink("Doctors")
    expectNavLink("Audit Logs")
  })

  it("renders user name in footer", async () => {
    const { SidebarAdmin } = await import("@/components/sidebar-admin")
    renderWithSidebar(<SidebarAdmin user={mockUser} />)
    expect(screen.getByText("Juan Dela Cruz")).toBeDefined()
  })

  it("renders support and feedback links", async () => {
    const { SidebarAdmin } = await import("@/components/sidebar-admin")
    renderWithSidebar(<SidebarAdmin user={mockUser} />)
    expectNavLink("Support")
    expectNavLink("Feedback")
  })
})
