import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { formatViolations, runAxe } from "./helpers/a11y"
import { setTrpcHandlers } from "./helpers/trpc-mock"

vi.mock("@/lib/trpc/client", async () => {
  const mod = await import("./helpers/trpc-mock")
  return {
    useTRPC: () => mod.useTRPC(),
    useTRPCClient: () => mod.useTRPCClient(),
  }
})

vi.mock("@workspace/ui/components/toast", () => ({
  toast: Object.assign(vi.fn(), { dismiss: vi.fn() }),
}))

vi.mock("@/hooks/use-scroll-reveal", () => ({
  useScrollReveal: () => null,
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => ({
    get: () => null,
  }),
  usePathname: () => "/",
  Link: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

/** Render a page inside a fresh query client and assert WCAG A/AA. */
async function expectAccessible(
  element: HTMLElement,
  label: string,
): Promise<void> {
  const violations = await runAxe(element)
  expect(
    formatViolations(violations),
    `${label} has ${violations.length} accessibility violation(s)`,
  ).toBe("")
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
}

describe("accessibility — public auth pages", () => {
  it("sign-in page has no WCAG A/AA violations", async () => {
    const SignInPage = (await import("@/app/(auth)/sign-in/page")).default
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <SignInPage />
      </QueryClientProvider>,
    )
    await screen.findByLabelText(/email/i)
    await expectAccessible(container, "sign-in page")
  })

  it("sign-up page has no WCAG A/AA violations", async () => {
    const SignUpPage = (await import("@/app/(auth)/sign-up/page")).default
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <SignUpPage />
      </QueryClientProvider>,
    )
    await screen.findByLabelText(/email/i)
    await expectAccessible(container, "sign-up page")
  })
})

describe("accessibility — admin console", () => {
  it("admin users page has no WCAG A/AA violations", async () => {
    setTrpcHandlers({
      admin: {
        listUsers: {
          query: () => ({
            items: [
              {
                id: "1",
                email: "patient@test.com",
                name: "Patient One",
                role: "PATIENT",
                banned: false,
                createdAt: "2026-01-01T00:00:00Z",
              },
            ],
            total: 1,
          }),
        },
        setRole: { mutation: (input) => input },
        banUser: { mutation: (input) => input },
        unbanUser: { mutation: (input) => input },
        updateUser: { mutation: (input) => input },
      },
    })

    const AdminUsersPage = (await import("@/app/admin/users/page")).default
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <AdminUsersPage />
      </QueryClientProvider>,
    )
    await screen.findByText("Users Management")
    await waitFor(() => {
      expect(container.querySelectorAll("table").length).toBeGreaterThan(0)
    })
    await expectAccessible(container, "admin users page")
  })
})

describe("accessibility — patient flows", () => {
  it("booking page has no WCAG A/AA violations", async () => {
    setTrpcHandlers({
      doctors: {
        list: { query: () => [] },
        byId: { query: () => null },
      },
      availability: { getAvailableSlots: { query: () => [] } },
      appointments: { create: { mutation: (input) => input } },
      recommendations: { recommend: { mutation: () => ({ doctors: [] }) } },
    })

    const BookPage = (await import("@/app/patient/appointments/book/page"))
      .default
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <BookPage />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(container.querySelectorAll("button").length).toBeGreaterThan(0)
    })
    await expectAccessible(container, "booking page")
  })

  it("profile settings has no WCAG A/AA violations", async () => {
    setTrpcHandlers({
      patients: {
        updateMe: { mutation: (input) => input },
        me: {
          query: () => ({
            dob: "1990-05-05T00:00:00.000Z",
            sex: "female",
            phone: "+639171234567",
            address: "Quezon City",
            philhealthNumber: "PHL-123",
          }),
        },
      },
      users: {
        me: {
          query: () => ({
            id: "u1",
            email: "patient@test.com",
            name: "Patient One",
            role: "PATIENT",
            firstName: "Patient",
            middleName: null,
            lastName: "One",
            mobileVerified: true,
          }),
        },
        updateMe: { mutation: (input) => input },
      },
    })

    const { ProfileContent } = await import(
      "@/components/settings/profile-content"
    )
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <ProfileContent />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(container.querySelectorAll("input").length).toBeGreaterThan(0)
    })
    await expectAccessible(container, "profile settings")
  })

  it("session settings has no WCAG A/AA violations", async () => {
    setTrpcHandlers({
      users: {
        sessions: {
          query: () => [
            {
              id: "s1",
              token: "abc",
              createdAt: "2026-01-01T00:00:00Z",
              expiresAt: "2026-12-31T00:00:00Z",
              ipAddress: "127.0.0.1",
              userAgent: "Chrome",
              current: true,
            },
          ],
        },
        revokeSession: { mutation: () => ({ revoked: true }) },
        revokeOtherSessions: { mutation: () => ({ revoked: 1 }) },
      },
    })

    const { SessionsContent } = await import(
      "@/components/settings/sessions-content"
    )
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <SessionsContent />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(container.textContent).toContain("Chrome")
    })
    await expectAccessible(container, "session settings")
  })
})

describe("accessibility — chat and documents", () => {
  it("chat page has no WCAG A/AA violations", async () => {
    setTrpcHandlers({
      users: { me: { query: () => ({ id: "u1", role: "PATIENT" }) } },
      chat: {
        conversations: { query: () => [] },
        contacts: { query: () => [] },
        unreadCount: { query: () => 0 },
        conversation: { query: () => [] },
        send: { mutation: (input) => input },
        markAsRead: { mutation: () => ({ count: 0 }) },
      },
    })

    const { ChatPage } = await import("@/components/chat-page")
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <ChatPage
          userRole="PATIENT"
          description="Chat"
          contactSearchPlaceholder="Search"
          emptyContactsMessage="No contacts"
        />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(container.querySelectorAll("input").length).toBeGreaterThan(0)
    })
    await expectAccessible(container, "chat page")
  })

  it("medical documents component has no WCAG A/AA violations", async () => {
    setTrpcHandlers({
      documents: { byAppointment: { query: () => [] } },
    })

    const { MedicalDocumentsCard } = await import(
      "@/components/medical-documents"
    )
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <MedicalDocumentsCard appointmentId="apt-1" />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(container.textContent).toContain("Medical Documents")
    })
    await expectAccessible(container, "medical documents")
  })
})

describe("accessibility — doctor and admin flows", () => {
  it("doctor schedule page has no WCAG A/AA violations", async () => {
    setTrpcHandlers({
      availability: {
        getMyAvailability: { query: () => ({ availability: [] }) },
        getTimeOff: { query: () => [] },
        setAvailability: { mutation: (input) => input },
        addTimeOff: { mutation: (input) => input },
        deleteTimeOff: { mutation: () => ({ deleted: true }) },
      },
    })

    const SchedulePage = (await import("@/app/doctor/schedule/page")).default
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <SchedulePage />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(container.querySelectorAll("button").length).toBeGreaterThan(0)
    })
    await expectAccessible(container, "doctor schedule")
  })

  it("doctor register page has no WCAG A/AA violations", async () => {
    setTrpcHandlers({
      doctors: {
        myProfile: {
          query: () => {
            throw new Error("No doctor profile yet")
          },
        },
      },
    })

    const RegisterPage = (await import("@/app/doctor/register/page")).default
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <RegisterPage />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(container.querySelectorAll("input").length).toBeGreaterThan(0)
    })
    await expectAccessible(container, "doctor register")
  })

  it("admin doctors page has no WCAG A/AA violations", async () => {
    setTrpcHandlers({
      admin: {
        listAllDoctors: { query: () => ({ items: [], total: 0 }) },
        approveDoctor: { mutation: (input) => input },
        rejectDoctor: { mutation: (input) => input },
        verifyDoctor: { mutation: (input) => input },
        unverifyDoctor: { mutation: (input) => input },
      },
    })

    const AdminDoctorsPage = (await import("@/app/admin/doctors/page")).default
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <AdminDoctorsPage />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(container.textContent).toContain("Doctor Verification")
    })
    await expectAccessible(container, "admin doctors")
  })

  it("home page has no WCAG A/AA violations", async () => {
    setTrpcHandlers({
      doctors: { list: { query: () => [] } },
    })
    const HomePage = (await import("@/app/page")).default
    const queryClient = makeQueryClient()
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <HomePage />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(
        container.querySelectorAll("button, input").length,
      ).toBeGreaterThan(0)
    })
    await expectAccessible(container, "home page")
  })
})
