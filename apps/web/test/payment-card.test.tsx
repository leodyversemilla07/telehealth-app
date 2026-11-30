import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const push = vi.fn()
const replace = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  useParams: () => ({ reference: "pay_ref" }),
}))

vi.mock("@/lib/trpc/client", async () => {
  const mod = await import("./helpers/trpc-mock")
  return { useTRPC: () => mod.useTRPC() }
})

import { PaymentCard } from "@/components/payment-card"
import { getLastTrpcCall, setTrpcHandlers } from "./helpers/trpc-mock"

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

const pendingPayment = {
  id: "pay-1",
  appointmentId: "appt-1",
  amount: 750,
  currency: "PHP",
  status: "PENDING",
  provider: "mock",
  providerMode: "test",
  providerLabel: "Local test checkout",
  reference: "pay_ref",
  checkoutUrl: "/patient/payments/checkout/pay_ref",
  paidAt: null,
  refundedAt: null,
  failureReason: null,
  createdAt: "2026-11-29T10:00:00.000Z",
  doctorName: "Dr. Dela Cruz",
  appointmentStartTime: "2026-12-01T10:00:00.000Z",
}

/** The mock proxy only exposes the registered procedures. */
function paymentHandlers(payments: unknown[] = []) {
  return {
    payments: {
      myPayments: { query: () => payments },
      activeProvider: {
        query: () => ({
          id: "mock",
          label: "Local test checkout",
          testMode: true,
          manualConfirmation: true,
          supportedMethods: ["test"],
          supportedCurrencies: ["PHP"],
        }),
      },
      createCheckout: {
        mutation: () => ({
          ...pendingPayment,
          checkoutUrl: "/patient/payments/checkout/pay_ref",
        }),
      },
    },
  }
}

beforeEach(() => {
  push.mockReset()
  replace.mockReset()
  setTrpcHandlers(paymentHandlers())
})

describe("PaymentCard", () => {
  it("offers the checkout when the appointment is not paid yet", async () => {
    render(<PaymentCard appointmentId="appt-1" />, { wrapper })

    expect(await screen.findByRole("button", { name: /pay now/i })).toBeTruthy()
  })

  it("opens the checkout and navigates to the provider page", async () => {
    const user = userEvent.setup()
    render(<PaymentCard appointmentId="appt-1" />, { wrapper })

    const button = await screen.findByRole("button", { name: /pay now/i })
    await user.click(button)

    await waitFor(() => {
      expect(getLastTrpcCall("payments.createCheckout")).toEqual({
        path: "payments.createCheckout",
        type: "mutation",
        input: { appointmentId: "appt-1" },
      })
    })
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/patient/payments/checkout/pay_ref"),
    )
  })

  it("shows the settled amount instead of the pay button", async () => {
    setTrpcHandlers(
      paymentHandlers([
        {
          ...pendingPayment,
          status: "PAID",
          paidAt: "2026-11-29T11:00:00.000Z",
        },
      ]),
    )

    render(<PaymentCard appointmentId="appt-1" />, { wrapper })

    expect(await screen.findByText("Paid")).toBeTruthy()
    expect(screen.getByText(/₱750/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: /pay now/i })).toBeNull()
  })

  it("explains that a cancelled appointment is no longer payable", async () => {
    setTrpcHandlers(
      paymentHandlers([{ ...pendingPayment, status: "CANCELLED" }]),
    )

    render(<PaymentCard appointmentId="appt-1" />, { wrapper })

    expect(await screen.findByText(/no longer payable/i)).toBeTruthy()
  })

  it("shows the doctor's listed fee before a checkout exists", async () => {
    render(<PaymentCard appointmentId="appt-1" amount={500} />, { wrapper })

    expect(await screen.findByText("₱500.00")).toBeTruthy()
    expect(screen.getByRole("button", { name: /pay now/i })).toBeTruthy()
  })

  it("does not offer a checkout for another appointment's payment", async () => {
    setTrpcHandlers(
      paymentHandlers([{ ...pendingPayment, appointmentId: "appt-2" }]),
    )

    render(<PaymentCard appointmentId="appt-1" />, { wrapper })

    expect(await screen.findByRole("button", { name: /pay now/i })).toBeTruthy()
  })
})
