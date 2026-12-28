import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { getTrpcCalls, setTrpcHandlers } from "./helpers/trpc-mock"

vi.mock("@/lib/trpc/client", async () => {
  const mod = await import("./helpers/trpc-mock")
  return { useTRPC: () => mod.useTRPC() }
})

vi.mock("@workspace/ui/components/toast", () => ({
  toast: Object.assign(vi.fn(), { dismiss: vi.fn() }),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

const MOCK_DOCTORS = {
  items: [
    {
      id: "d1",
      userId: "u1",
      specialty: "Cardiology",
      prcLicenseNumber: "PRC123456",
      prcLicenseExpiry: "2027-06-01T00:00:00Z",
      philhealthAccreditation: "PHL-001",
      bio: "Experienced heart specialist",
      clinicAddress: "Quezon City",
      pricePerVisit: 1500,
      isApproved: true,
      isVerified: false,
      rejectionReason: null,
      createdAt: "2026-01-15T00:00:00Z",
      user: {
        id: "u1",
        name: "Dr. Heart",
        email: "heart@clinic.com",
        image: null,
      },
    },
    {
      id: "d2",
      userId: "u2",
      specialty: "Dermatology",
      prcLicenseNumber: "PRC789012",
      prcLicenseExpiry: "2026-12-01T00:00:00Z",
      philhealthAccreditation: null,
      bio: "Skin care expert",
      clinicAddress: "Makati",
      pricePerVisit: 2000,
      isApproved: false,
      isVerified: false,
      rejectionReason: null,
      createdAt: "2026-03-20T00:00:00Z",
      user: {
        id: "u2",
        name: "Dr. Skin",
        email: "skin@clinic.com",
        image: null,
      },
    },
    {
      id: "d3",
      userId: "u3",
      specialty: "Pediatrics",
      prcLicenseNumber: "PRC345678",
      prcLicenseExpiry: "2028-01-01T00:00:00Z",
      philhealthAccreditation: "PHL-002",
      bio: "Child health specialist",
      clinicAddress: "Pasig",
      pricePerVisit: 1200,
      isApproved: true,
      isVerified: false,
      rejectionReason: null,
      createdAt: "2026-02-10T00:00:00Z",
      user: {
        id: "u3",
        name: "Dr. Child",
        email: "child@clinic.com",
        image: null,
      },
    },
  ],
  total: 3,
  limit: 10,
  offset: 0,
  statusCounts: { PENDING: 1, APPROVED: 2, REJECTED: 0 },
}

function mockDoctorsQuery(input: unknown) {
  const filters = (input ?? {}) as {
    search?: string
    status?: "PENDING" | "APPROVED" | "REJECTED"
  }
  const term = filters.search?.toLowerCase() ?? ""
  const searchMatches = MOCK_DOCTORS.items.filter(
    (doctor) =>
      !term ||
      doctor.user.email.toLowerCase().includes(term) ||
      doctor.user.name?.toLowerCase().includes(term) ||
      doctor.specialty.toLowerCase().includes(term) ||
      doctor.prcLicenseNumber.toLowerCase().includes(term),
  )
  const statusOf = (doctor: (typeof MOCK_DOCTORS.items)[number]) => {
    if (doctor.isApproved) return "APPROVED" as const
    if (doctor.rejectionReason) return "REJECTED" as const
    return "PENDING" as const
  }
  const items = filters.status
    ? searchMatches.filter((doctor) => statusOf(doctor) === filters.status)
    : searchMatches
  const statusCounts = { PENDING: 0, APPROVED: 0, REJECTED: 0 }
  for (const doctor of searchMatches) statusCounts[statusOf(doctor)] += 1

  return { ...MOCK_DOCTORS, items, total: items.length, statusCounts }
}

async function renderAdminDoctors({ fail = false } = {}) {
  const AdminDoctorsPage = (await import("@/app/admin/doctors/page")).default

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  setTrpcHandlers({
    admin: {
      listAllDoctors: {
        query: fail
          ? () => Promise.reject(new Error("network down"))
          : (input: unknown) => mockDoctorsQuery(input),
      },
      approveDoctor: { mutation: () => ({ id: "d1" }) },
      rejectDoctor: { mutation: () => ({ id: "d1" }) },
      verifyDoctor: { mutation: () => ({ id: "d1" }) },
      unverifyDoctor: { mutation: () => ({ id: "d1" }) },
    },
  })

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AdminDoctorsPage />
    </QueryClientProvider>,
  )

  await screen.findByText("Doctor Verification")
  return result
}

async function doctorTable() {
  return within(await screen.findByRole("table"))
}

describe("AdminDoctorsPage", () => {
  beforeEach(() => {
    setTrpcHandlers({})
  })

  it("renders the page title and description", async () => {
    await renderAdminDoctors()
    expect(screen.getByText("Doctor Verification")).toBeDefined()
    expect(
      screen.getByText(
        "Review and approve licensed doctors after verifying their PRC credentials.",
      ),
    ).toBeDefined()
  })

  it("renders the search input", async () => {
    await renderAdminDoctors()
    expect(
      screen.getByPlaceholderText("Search by name, email, or specialty..."),
    ).toBeDefined()
  })

  it("shows stats counts", async () => {
    await renderAdminDoctors()
    // Wait for data to load, then find the stats
    expect(await screen.findByText("Total:")).toBeDefined()
  })

  it("renders status filter pills", async () => {
    await renderAdminDoctors()
    expect(screen.getByText("All")).toBeDefined()
    expect(screen.getByText("Pending")).toBeDefined()
    expect(screen.getByText("Approved")).toBeDefined()
  })

  it("shows doctor rows after loading", async () => {
    await renderAdminDoctors()
    const table = await doctorTable()
    expect(table.getByText("Dr. Heart")).toBeInTheDocument()
    expect(table.getByText("Dr. Skin")).toBeDefined()
    expect(table.getByText("Dr. Child")).toBeDefined()
  })

  it("shows pagination controls", async () => {
    await renderAdminDoctors()
    await screen.findByText("Rows per page:")
  })

  it("shows approve button for pending doctors", async () => {
    await renderAdminDoctors()
    const table = await doctorTable()
    expect(table.getByText("Dr. Heart")).toBeInTheDocument()
    const approveButtons = table.getAllByRole("button", { name: "Approve" })
    expect(approveButtons.length).toBe(1)
  })

  it("shows revoke button for approved doctors", async () => {
    await renderAdminDoctors()
    const table = await doctorTable()
    expect(table.getByText("Dr. Heart")).toBeInTheDocument()
    const revokeButtons = table.getAllByRole("button", { name: "Revoke" })
    expect(revokeButtons.length).toBe(2)
  })

  it("approves a pending doctor", async () => {
    await renderAdminDoctors()
    const table = await doctorTable()
    const row = await table.findByRole("row", { name: /dr. skin/i })

    await userEvent
      .setup()
      .click(within(row).getByRole("button", { name: "Approve" }))

    await waitFor(() =>
      expect(getTrpcCalls()).toContainEqual({
        path: "admin.approveDoctor",
        type: "mutation",
        input: { id: "d2" },
      }),
    )
  })

  it("verifies an approved doctor's credentials", async () => {
    await renderAdminDoctors()
    const table = await doctorTable()
    expect(table.getByText("Dr. Heart")).toBeInTheDocument()

    await userEvent
      .setup()
      .click(
        within(table.getByRole("row", { name: /dr. heart/i })).getByRole(
          "button",
          { name: "Verify" },
        ),
      )

    await waitFor(() =>
      expect(getTrpcCalls()).toContainEqual({
        path: "admin.verifyDoctor",
        type: "mutation",
        input: { id: "d1" },
      }),
    )
  })

  it("revokes approval through the reject dialog with a reason", async () => {
    await renderAdminDoctors()
    const table = await doctorTable()
    expect(table.getByText("Dr. Heart")).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(
      within(table.getByRole("row", { name: /dr. heart/i })).getByRole(
        "button",
        { name: "Revoke" },
      ),
    )
    await screen.findByText("Revoke doctor approval")

    await user.type(
      screen.getByLabelText("Rejection reason"),
      "PRC license could not be validated",
    )
    await user.click(screen.getByText("Confirm rejection"))

    await waitFor(() =>
      expect(getTrpcCalls()).toContainEqual({
        path: "admin.rejectDoctor",
        type: "mutation",
        input: { id: "d1", reason: "PRC license could not be validated" },
      }),
    )
  })

  it("closes the reject dialog without patching on Cancel", async () => {
    await renderAdminDoctors()
    const table = await doctorTable()
    expect(table.getByText("Dr. Heart")).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(
      within(table.getByRole("row", { name: /dr. heart/i })).getByRole(
        "button",
        { name: "Revoke" },
      ),
    )
    await screen.findByText("Revoke doctor approval")
    await user.click(screen.getByText("Cancel"))

    await waitFor(() =>
      expect(screen.queryByText("Revoke doctor approval")).toBeNull(),
    )
    expect(
      getTrpcCalls().filter((call) => call.type === "mutation"),
    ).toHaveLength(0)
  })

  it("filters to pending doctors only", async () => {
    await renderAdminDoctors()
    const table = await doctorTable()
    expect(table.getByText("Dr. Heart")).toBeInTheDocument()

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /^Pending/ }))

    expect(await table.findByText("Dr. Skin")).toBeDefined()
    await waitFor(() => {
      expect(screen.queryAllByText("Dr. Heart")).toHaveLength(0)
    })
  })

  it("filters by search term across name, email and specialty", async () => {
    await renderAdminDoctors()
    const table = await doctorTable()
    expect(table.getByText("Dr. Heart")).toBeInTheDocument()

    await userEvent
      .setup()
      .type(
        screen.getByPlaceholderText("Search by name, email, or specialty..."),
        "dermatology",
      )

    expect(await table.findByText("Dr. Skin")).toBeDefined()
    await waitFor(() => {
      expect(screen.queryAllByText("Dr. Heart")).toHaveLength(0)
    })
  })

  it("shows the empty state when a filter matches nothing", async () => {
    await renderAdminDoctors()
    const table = await doctorTable()
    expect(table.getByText("Dr. Heart")).toBeInTheDocument()

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /^Rejected/ }))

    expect(await screen.findByText("No doctors found")).toBeDefined()
  })

  it("surfaces an error alert when the fetch fails", async () => {
    await renderAdminDoctors({ fail: true })

    expect(await screen.findByText("Failed to retrieve doctors")).toBeDefined()
    expect(screen.getByText("network down")).toBeDefined()
  })
})
