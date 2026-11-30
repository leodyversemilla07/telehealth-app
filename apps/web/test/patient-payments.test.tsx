import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useParams: () => ({}),
}))

vi.mock("@/lib/trpc/client", async () => {
  const mod = await import("./helpers/trpc-mock")
  return { useTRPC: () => mod.useTRPC() }
})

import PatientPaymentsPage from "@/app/patient/payments/page"
import { setTrpcHandlers } from "./helpers/trpc-mock"

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

const paidPayment = {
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

function paymentHandlers(payments: unknown[] = []) {
  return {
    payments: {
      myPayments: { query: () => payments },
    },
  }
}

beforeEach(() => {
  setTrpcHandlers(paymentHandlers())
})

describe("patient payments page", () => {
  it("explains that there is nothing to pay yet", async () => {
    render(<PatientPaymentsPage />, { wrapper })

    expect(await screen.findByText(/no payments yet/i)).toBeTruthy()
  })

  it("lists a settled payment with its amount and status", async () => {
    setTrpcHandlers(paymentHandlers([paidPayment]))

    render(<PatientPaymentsPage />, { wrapper })

    expect(await screen.findByText("₱500.00")).toBeTruthy()
    expect(screen.getByText("Paid")).toBeTruthy()
    expect(screen.getByText(/Dr\. Maria Santos/)).toBeTruthy()
    expect(screen.getByRole("link", { name: /view appointment/i })).toBeTruthy()
  })

  it("marks a refunded payment", async () => {
    setTrpcHandlers(paymentHandlers([{ ...paidPayment, status: "REFUNDED" }]))

    render(<PatientPaymentsPage />, { wrapper })

    expect(await screen.findByText("Refunded")).toBeTruthy()
  })
})
