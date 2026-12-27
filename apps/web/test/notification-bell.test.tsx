import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NotificationBell } from "@/components/notification-bell"

const state = vi.hoisted(() => ({
  push: vi.fn(),
  markRead: vi.fn(),
  notifications: [] as Array<{
    id: string
    title: string
    body: string | null
    url: string | null
    isRead: boolean
    createdAt: string
  }>,
}))
const navigation = vi.hoisted(() => ({ push: vi.fn() }))

vi.mock("next/navigation", () => ({ useRouter: () => navigation }))
vi.mock("@/hooks/use-notifications", () => ({
  useMarkAllAsRead: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkAsRead: () => ({ mutate: state.markRead }),
  useNotificationSocket: vi.fn(),
  useNotifications: () => ({
    data: { items: state.notifications },
    isPending: false,
  }),
  useUnreadCount: () => ({ data: { count: 0 } }),
}))
vi.mock("@/hooks/use-push-notifications", () => ({
  usePushNotifications: () => ({
    isSupported: false,
    isSubscribed: false,
    permission: "default",
    isLoading: false,
    subscribe: state.push,
    unsubscribe: state.push,
  }),
}))
vi.mock("@workspace/ui/components/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuItem: ({
    children,
    onClick,
  }: {
    children: React.ReactNode
    onClick?: () => void
  }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
}))
vi.mock("@workspace/ui/components/tooltip", () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}))

const notification = (
  overrides: Partial<(typeof state.notifications)[number]> = {},
) => ({
  id: "n1",
  title: "Appointment Booked Successfully",
  body: "Your consultation is booked.",
  url: "/patient/appointments/appt-1",
  isRead: true,
  createdAt: "2026-12-27T09:00:00.000Z",
  ...overrides,
})

describe("NotificationBell", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.notifications = [notification()]
  })

  it("opens the linked appointment even when the notification is already read", () => {
    render(<NotificationBell />)

    fireEvent.click(
      screen.getByRole("button", { name: /appointment booked successfully/i }),
    )

    expect(navigation.push).toHaveBeenCalledWith("/patient/appointments/appt-1")
    expect(state.markRead).not.toHaveBeenCalled()
  })

  it("marks an unread booking notification as read and opens its appointment", () => {
    state.notifications = [notification({ isRead: false })]
    render(<NotificationBell />)

    fireEvent.click(
      screen.getByRole("button", { name: /appointment booked successfully/i }),
    )

    expect(state.markRead).toHaveBeenCalledWith({ id: "n1" })
    expect(navigation.push).toHaveBeenCalledWith("/patient/appointments/appt-1")
  })

  it("routes legacy booking notifications without a link to appointments", () => {
    state.notifications = [notification({ url: null })]
    render(<NotificationBell />)

    fireEvent.click(
      screen.getByRole("button", { name: /appointment booked successfully/i }),
    )

    expect(navigation.push).toHaveBeenCalledWith("/patient/appointments")
  })

  it("does not navigate to an external URL stored in a notification", () => {
    state.notifications = [notification({ url: "https://example.com" })]
    render(<NotificationBell />)

    fireEvent.click(
      screen.getByRole("button", { name: /appointment booked successfully/i }),
    )

    expect(navigation.push).not.toHaveBeenCalled()
  })
})
