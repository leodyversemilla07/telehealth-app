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

const MOCK_USERS = {
  items: [
    {
      id: "1",
      email: "admin@test.com",
      name: "Admin User",
      role: "ADMIN",
      banned: false,
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "2",
      email: "doctor@test.com",
      name: "Doctor User",
      role: "DOCTOR",
      banned: false,
      createdAt: "2026-02-01T00:00:00Z",
    },
    {
      id: "3",
      email: "patient@test.com",
      name: "Patient User",
      role: "PATIENT",
      banned: false,
      createdAt: "2026-03-01T00:00:00Z",
    },
    {
      id: "4",
      email: "banned@test.com",
      name: "Banned User",
      role: "PATIENT",
      banned: true,
      banReason: "Spam",
      createdAt: "2026-04-01T00:00:00Z",
    },
  ],
  total: 4,
  limit: 10,
  offset: 0,
  roleCounts: { PATIENT: 2, DOCTOR: 1, ADMIN: 1 },
}

function mockUsersQuery(input: unknown) {
  const filters = (input ?? {}) as {
    search?: string
    role?: "PATIENT" | "DOCTOR" | "ADMIN"
  }
  const term = filters.search?.toLowerCase() ?? ""
  const searchMatches = MOCK_USERS.items.filter(
    (user) =>
      !term ||
      user.email.toLowerCase().includes(term) ||
      user.name?.toLowerCase().includes(term),
  )
  const items = filters.role
    ? searchMatches.filter((user) => user.role === filters.role)
    : searchMatches
  const roleCounts = { PATIENT: 0, DOCTOR: 0, ADMIN: 0 }
  for (const user of searchMatches) {
    roleCounts[user.role as keyof typeof roleCounts] += 1
  }

  return { ...MOCK_USERS, items, total: items.length, roleCounts }
}

async function renderAdminUsers({ fail = false } = {}) {
  const AdminUsersPage = (await import("@/app/admin/users/page")).default

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  setTrpcHandlers({
    admin: {
      listUsers: {
        query: fail
          ? () => Promise.reject(new Error("network down"))
          : (input: unknown) => mockUsersQuery(input),
      },
      setRole: {
        mutation: () => ({ id: "1", email: "admin@test.com", role: "DOCTOR" }),
      },
      banUser: {
        mutation: () => ({ id: "1", email: "admin@test.com", banned: true }),
      },
      unbanUser: {
        mutation: () => ({ id: "4", email: "banned@test.com", banned: false }),
      },
    },
  })

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AdminUsersPage />
    </QueryClientProvider>,
  )

  await screen.findByText("Users Management")
  return result
}

/** First element carrying the label, with an explicit failure instead of `!`. */
function first(label: string): HTMLElement {
  const [el] = screen.getAllByText(label)
  if (!el) throw new Error(`No element found for ${label}`)
  return el
}

describe("AdminUsersPage", () => {
  beforeEach(() => {
    setTrpcHandlers({})
  })

  it("renders the page title", async () => {
    await renderAdminUsers()
    expect(screen.getByText("Users Management")).toBeDefined()
  })

  it("renders the search bar", async () => {
    await renderAdminUsers()
    expect(
      screen.getByPlaceholderText("Search by name or email..."),
    ).toBeDefined()
  })

  it("renders role filter pills", async () => {
    await renderAdminUsers()
    expect(screen.getByText("All")).toBeDefined()
    expect(screen.getByText("Patient")).toBeDefined()
    expect(screen.getByText("Doctor")).toBeDefined()
    expect(screen.getByText("Admin")).toBeDefined()
  })

  it("shows total count", async () => {
    await renderAdminUsers()
    expect(await screen.findByText("Rows per page:")).toBeDefined()
    // Pagination shows total in format "Page 1 of 1 · 4 total"
    await screen.findByText(/total/)
  })

  it("filters users by role when clicking a pill", async () => {
    await renderAdminUsers()
    await screen.findByText("Rows per page:")

    const user = userEvent.setup()
    const doctorPill = screen.getByText("Doctor")
    await user.click(doctorPill)

    // doctor@test.com appears in both visible and mobile spans
    const matches = await screen.findAllByText("doctor@test.com")
    expect(matches.length).toBeGreaterThanOrEqual(1)
    await waitFor(() => {
      expect(screen.queryAllByText("admin@test.com")).toHaveLength(0)
    })
  })

  it("filters users by search query", async () => {
    await renderAdminUsers()
    await screen.findByText("Rows per page:")

    const user = userEvent.setup()
    const searchInput = screen.getByPlaceholderText(
      "Search by name or email...",
    )
    await user.type(searchInput, "doctor")

    const matches = await screen.findAllByText("doctor@test.com")
    expect(matches.length).toBeGreaterThanOrEqual(1)
    await waitFor(() => {
      expect(screen.queryAllByText("admin@test.com")).toHaveLength(0)
    })
  })

  it("shows pagination controls", async () => {
    await renderAdminUsers()
    await screen.findByText("Rows per page:")
  })

  it("renders the pagination as keyboard-operable buttons", async () => {
    await renderAdminUsers()
    await screen.findByText("Rows per page:")

    // The controls must be reachable and operable from the keyboard: they
    // expose button semantics and sit in the tab order (upstream renders
    // focusable <a role="button"> elements activated with Enter/Space).
    const pageButton = screen.getByRole("button", { name: "1" })
    expect(pageButton).toHaveAttribute("tabindex", "0")

    const previous = screen.getByRole("button", { name: "Go to previous page" })
    expect(previous).toHaveAttribute("tabindex", "0")
    // The first page has nowhere to go back to — say so programmatically,
    // not just with a faded style.
    expect(previous).toHaveAttribute("aria-disabled", "true")
  })

  it("labels the search input for assistive technology", async () => {
    await renderAdminUsers()
    const input = await screen.findByRole("searchbox", {
      name: /search users by name or email/i,
    })
    expect(input).toBeDefined()
  })

  it("bans a user through the dialog with a reason", async () => {
    await renderAdminUsers()
    await screen.findByText("Rows per page:")

    const user = userEvent.setup()
    await user.click(first("Ban"))
    await screen.findByText("Ban User Account")

    await user.type(
      screen.getByPlaceholderText("Violation of terms, spamming..."),
      "Abusive messages",
    )
    await user.click(screen.getByText("Confirm Ban"))

    await waitFor(() =>
      expect(getTrpcCalls()).toContainEqual({
        path: "admin.banUser",
        type: "mutation",
        input: { id: "1", reason: "Abusive messages" },
      }),
    )
  })

  it("unbans a banned user", async () => {
    await renderAdminUsers()
    await screen.findByText("Rows per page:")

    const table = within(await screen.findByRole("table"))
    await userEvent.setup().click(table.getByRole("button", { name: "Unban" }))

    await waitFor(() =>
      expect(getTrpcCalls()).toContainEqual({
        path: "admin.unbanUser",
        type: "mutation",
        input: { id: "4" },
      }),
    )
  })

  it("opens the role-change dialog for a non-admin user", async () => {
    await renderAdminUsers()
    await screen.findByText("Rows per page:")

    await userEvent.setup().click(first("Promote"))

    expect(await screen.findByText("Change User Role")).toBeDefined()
    expect(screen.getByText("Confirm Role Change")).toBeDefined()
  })

  it("shows the empty state and resets the search", async () => {
    await renderAdminUsers()
    await screen.findByText("Rows per page:")

    const user = userEvent.setup()
    await user.type(
      screen.getByPlaceholderText("Search by name or email..."),
      "nobody",
    )

    expect(await screen.findByText("No matching users found")).toBeDefined()
    await user.click(screen.getByText("Reset search filter"))
    // email renders in both the mobile and desktop columns
    expect(
      (await screen.findAllByText("doctor@test.com")).length,
    ).toBeGreaterThan(0)
  })

  it("surfaces an error alert when the fetch fails", async () => {
    await renderAdminUsers({ fail: true })

    expect(await screen.findByText("Failed to retrieve users")).toBeDefined()
    expect(screen.getByText("network down")).toBeDefined()
  })
})
