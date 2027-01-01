import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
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

type AlertFixture = {
  id: string
  title: string
  message: string
  read: boolean
  createdAt: string
}

function makeAlerts(): AlertFixture[] {
  return [
    {
      id: "alert-1",
      title: "New Sign-In",
      message: "A new device signed in.",
      read: false,
      createdAt: "2026-12-01T10:00:00.000Z",
    },
    {
      id: "alert-2",
      title: "Password Changed",
      message: "Your password was updated.",
      read: true,
      createdAt: "2026-11-20T10:00:00.000Z",
    },
  ]
}

async function renderAlertsContent(alerts: AlertFixture[]) {
  const state = { alerts }
  setTrpcHandlers({
    securityAlerts: {
      list: { query: () => state.alerts },
      markAllRead: {
        mutation: () => {
          state.alerts = state.alerts.map((alert) => ({
            ...alert,
            read: true,
          }))
          return { success: true }
        },
      },
    },
  })

  const { AlertsContent } = await import("@/components/settings/alerts-content")
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <AlertsContent />
    </QueryClientProvider>,
  )
  return state
}

describe("AlertsContent", () => {
  beforeEach(() => {
    setTrpcHandlers({})
  })

  it("renders alerts and marks them all read", async () => {
    const user = userEvent.setup()
    await renderAlertsContent(makeAlerts())

    expect(await screen.findByText("New Sign-In")).toBeDefined()
    expect(screen.getByText("Password Changed")).toBeDefined()

    const markRead = screen.getByRole("button", {
      name: /mark all security alerts as read/i,
    })
    expect(markRead.hasAttribute("disabled")).toBe(false)
    await user.click(markRead)

    await waitFor(() => {
      expect(getTrpcCalls()).toContainEqual({
        path: "securityAlerts.markAllRead",
        type: "mutation",
        input: undefined,
      })
    })
    await waitFor(() => {
      expect(markRead.hasAttribute("disabled")).toBe(true)
    })
  })

  it("disables mark all read when every alert is already read", async () => {
    await renderAlertsContent(
      makeAlerts().map((alert) => ({ ...alert, read: true })),
    )
    expect(await screen.findByText("New Sign-In")).toBeDefined()
    expect(
      screen
        .getByRole("button", { name: /mark all security alerts as read/i })
        .hasAttribute("disabled"),
    ).toBe(true)
  })

  it("shows the empty state without a mark-all-read control", async () => {
    await renderAlertsContent([])
    expect(await screen.findByText("No security alerts.")).toBeDefined()
    expect(
      screen.queryByRole("button", {
        name: /mark all security alerts as read/i,
      }),
    ).toBeNull()
  })
})
