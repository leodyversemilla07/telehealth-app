import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/trpc/client", async () => {
  const mod = await import("./helpers/trpc-mock")
  return { useTRPC: () => mod.useTRPC() }
})

import {
  CONSENT_TYPES,
  useConsentExport,
  useConsentLogs,
  useConsentStatus,
  useRecordConsent,
  useRevokeAppointmentConsent,
} from "@/hooks/use-consent"
import { getTrpcCalls, setTrpcHandlers } from "./helpers/trpc-mock"

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => {
  setTrpcHandlers({})
})

describe("CONSENT_TYPES", () => {
  it("has 4 consent types with unique ids and labels", () => {
    expect(CONSENT_TYPES).toHaveLength(4)
    const ids = CONSENT_TYPES.map((t) => t.id)
    const labels = CONSENT_TYPES.map((t) => t.label)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(labels).size).toBe(labels.length)
    for (const type of CONSENT_TYPES) {
      expect(typeof type.id).toBe("string")
      expect(type.id.length).toBeGreaterThan(0)
      expect(type.description.length).toBeGreaterThan(0)
    }
  })

  it("defines the four expected consent categories", () => {
    expect(CONSENT_TYPES.map((t) => t.id)).toEqual([
      "privacy_policy",
      "data_sharing",
      "recording",
      "marketing",
    ])
  })
})

describe("useConsentLogs", () => {
  it("fetches consent logs from the API", async () => {
    setTrpcHandlers({
      consent: { list: { query: () => [{ id: "log1" }] } },
    })
    const { result } = renderHook(() => useConsentLogs(), { wrapper })
    await waitFor(() => expect(result.current.data).toEqual([{ id: "log1" }]))
    expect(getTrpcCalls()).toContainEqual({
      path: "consent.list",
      type: "query",
    })
  })
})

describe("useConsentStatus", () => {
  it("defaults every consent type to false with no logs", async () => {
    setTrpcHandlers({ consent: { list: { query: () => [] } } })
    const { result } = renderHook(() => useConsentStatus(), { wrapper })
    await waitFor(() =>
      expect(Object.keys(result.current).length).toBeGreaterThan(0),
    )
    expect(result.current.privacy_policy).toBe(false)
    expect(result.current.data_sharing).toBe(false)
    expect(result.current.recording).toBe(false)
    expect(result.current.marketing).toBe(false)
  })

  it("takes the latest log per consent type by createdAt", async () => {
    setTrpcHandlers({
      consent: {
        list: {
          query: () => [
            {
              id: "l-old",
              userId: "u1",
              consentType: "data_sharing",
              granted: true,
              ipAddress: null,
              createdAt: "2026-01-01T00:00:00.000Z",
            },
            {
              id: "l-new",
              userId: "u1",
              consentType: "data_sharing",
              granted: false,
              ipAddress: "1.2.3.4",
              createdAt: "2026-06-01T00:00:00.000Z",
            },
            {
              id: "l-rec",
              userId: "u1",
              consentType: "recording",
              granted: true,
              ipAddress: null,
              createdAt: "2026-02-01T00:00:00.000Z",
            },
          ],
        },
      },
    })
    const { result } = renderHook(() => useConsentStatus(), { wrapper })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    // newest log (June, granted=false) wins over the January grant
    expect(result.current.data_sharing).toBe(false)
    expect(result.current.recording).toBe(true)
    expect(result.current.privacy_policy).toBe(false)
    expect(result.current.privacy_policy).toBe(false)
  })
})

describe("useRecordConsent", () => {
  it("posts the record and invalidates the live log query", async () => {
    setTrpcHandlers({
      consent: {
        list: { query: () => [] },
        record: {
          mutation: () => ({
            id: "l1",
            userId: "u1",
            consentType: "privacy_policy",
            granted: true,
            ipAddress: null,
            appointmentId: null,
            policyVersion: null,
            createdAt: new Date("2026-06-01T00:00:00.000Z"),
          }),
        },
      },
    })
    // Keep a consent-log query mounted so invalidation has a live observer.
    const { result } = renderHook(
      () => ({ status: useConsentStatus(), record: useRecordConsent() }),
      { wrapper },
    )
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(
      getTrpcCalls().filter((call) => call.path === "consent.list"),
    ).toHaveLength(1)
    act(() => {
      result.current.record.mutate({
        consentType: "privacy_policy",
        granted: true,
      })
    })
    await waitFor(() =>
      expect(
        getTrpcCalls().filter((call) => call.path === "consent.record"),
      ).toHaveLength(1),
    )
    expect(getTrpcCalls()).toContainEqual({
      path: "consent.record",
      type: "mutation",
      input: { consentType: "privacy_policy", granted: true },
    })
    // onSuccess invalidates → the mounted log query refetches
    await waitFor(() =>
      expect(
        getTrpcCalls().filter((call) => call.path === "consent.list").length,
      ).toBeGreaterThanOrEqual(2),
    )
  })
})

describe("useRevokeAppointmentConsent", () => {
  it("sends the appointment id to the API", async () => {
    setTrpcHandlers({
      consent: {
        revokeForAppointment: {
          mutation: () => ({ id: "appt-1", status: "CANCELLED" }),
        },
      },
    })

    const { result } = renderHook(() => useRevokeAppointmentConsent(), {
      wrapper,
    })

    await act(async () => {
      result.current.mutate({ appointmentId: "appt-1" })
    })

    await waitFor(() =>
      expect(getTrpcCalls()).toContainEqual({
        path: "consent.revokeForAppointment",
        type: "mutation",
        input: { appointmentId: "appt-1" },
      }),
    )
  })
})

describe("useConsentExport", () => {
  it("does not fetch until it is triggered", async () => {
    setTrpcHandlers({
      consent: {
        export: {
          query: () => ({
            filename: "consent-history.json",
            mimeType: "application/json",
            content: "{}",
            recordCount: 0,
            generatedAt: "2026-11-29T00:00:00.000Z",
          }),
        },
      },
    })

    const { result } = renderHook(() => useConsentExport("csv"), { wrapper })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(
      getTrpcCalls().filter((call) => call.path === "consent.export"),
    ).toHaveLength(0)

    await act(async () => {
      await result.current.refetch()
    })

    await waitFor(() =>
      expect(getTrpcCalls()).toContainEqual({
        path: "consent.export",
        type: "query",
        input: { format: "csv" },
      }),
    )
  })
})
