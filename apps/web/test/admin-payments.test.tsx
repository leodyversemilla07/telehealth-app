import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { getLastTrpcCall, setTrpcHandlers } from "./helpers/trpc-mock"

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

const PAID_PAYMENT = {
  id: "pay-1",
  appointmentId: "appt-1",
  amount: 500,
  currency: "PHP",
  status: "PAID",
  provider: "mock",
  providerMode: "test",
  providerLabel: "Local test checkout",
  reference: "pay_ref",
  checkoutUrl: "/patient/payments/checkout/pay_ref",
  paidAt: "2026-11-29T11:00:00.000Z",
  refundedAt: null,
  failureReason: null,
  createdAt: "2026-11-29T10:00:00.000Z",
  patientId: "patient-1",
  patientName: "Alice Johnson",
  patientEmail: "alice@example.com",
  doctorName: "Dr. Maria Santos",
  appointmentStartTime: "2026-12-01T10:00:00.000Z",
}

async function renderAdminPayments(payments: unknown[] = [PAID_PAYMENT]) {
  const AdminPaymentsPage = (await import("@/app/admin/payments/page")).default

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  setTrpcHandlers({
    payments: {
      list: { query: () => payments },
      providers: {
        query: () => [
          {
            id: "mock",
            label: "Local test checkout",
            active: true,
            capabilities: {
              hostedCheckout: true,
              refunds: true,
              webhooks: false,
              manualConfirmation: true,
              testMode: true,
              supportedCurrencies: ["PHP"],
              supportedMethods: ["test"],
            },
          },
        ],
      },
      refund: {
        mutation: () => ({ ...PAID_PAYMENT, status: "REFUNDED" }),
      },
      reconcile: {
        mutation: () => ({ reconciled: true, payment: PAID_PAYMENT }),
      },
    },
  })

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AdminPaymentsPage />
    </QueryClientProvider>,
  )

  await screen.findByText("Transactions")
  return result
}

async function paymentTable() {
  return within(await screen.findByRole("table"))
}

describe("AdminPaymentsPage", () => {
  beforeEach(() => {
    setTrpcHandlers({})
  })

  it("lists the payments with patient, amount and status", async () => {
    await renderAdminPayments()

    const table = await paymentTable()
    expect(await table.findByText("Alice Johnson")).toBeDefined()
    expect(table.getByText("Dr. Maria Santos")).toBeDefined()
    expect(table.getByText(/₱500\.00/)).toBeDefined()
    expect(table.getByText("Paid")).toBeDefined()
  })

  it("says when no payment was recorded", async () => {
    await renderAdminPayments([])

    expect(
      await (await paymentTable()).findByText(/no payments recorded yet/i),
    ).toBeDefined()
  })

  it("refunds a settled payment after a reason was given", async () => {
    const user = userEvent.setup()
    await renderAdminPayments()

    await user.click(
      await (await paymentTable()).findByRole("button", { name: /^refund$/i }),
    )

    const dialog = await screen.findByRole("dialog")
    await user.type(
      within(dialog).getByLabelText("Reason"),
      "Doctor unavailable",
    )
    await user.click(within(dialog).getByRole("button", { name: /^refund$/i }))

    await waitFor(() => {
      expect(getLastTrpcCall("payments.refund")).toEqual({
        path: "payments.refund",
        type: "mutation",
        input: { id: "pay-1", reason: "Doctor unavailable" },
      })
    })
  })

  it("shows the active provider and the test-mode notice", async () => {
    await renderAdminPayments()

    expect(await screen.findAllByText(/local test checkout/i)).not.toHaveLength(
      0,
    )
    expect(screen.getAllByText(/test mode/i).length).toBeGreaterThan(0)
  })

  it("reconciles a pending payment with the provider", async () => {
    const user = userEvent.setup()
    await renderAdminPayments([
      { ...PAID_PAYMENT, status: "PENDING", providerMode: "live" },
    ])

    await user.click(
      await (await paymentTable()).findByRole("button", {
        name: /^reconcile$/i,
      }),
    )

    await waitFor(() => {
      expect(getLastTrpcCall("payments.reconcile")).toEqual({
        path: "payments.reconcile",
        type: "mutation",
        input: { id: "pay-1" },
      })
    })
  })

  it("keeps the refund button disabled without a reason", async () => {
    const user = userEvent.setup()
    await renderAdminPayments()

    await user.click(
      await (await paymentTable()).findByRole("button", { name: /^refund$/i }),
    )

    const dialog = await screen.findByRole("dialog")
    const confirm = within(dialog).getByRole("button", { name: /^refund$/i })
    expect(confirm.hasAttribute("disabled")).toBe(true)
  })
})
