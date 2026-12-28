import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import DoctorConsultationDetailPage from "@/app/doctor/consultations/[appointmentId]/page"
import { getLastTrpcCall, setTrpcHandlers } from "./helpers/trpc-mock"

vi.mock("@/lib/trpc/client", async () => {
  const mod = await import("./helpers/trpc-mock")
  return { useTRPC: () => mod.useTRPC() }
})

vi.mock("next/navigation", () => ({
  useParams: () => ({ appointmentId: "apt-1" }),
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock("@/components/medical-documents", () => ({
  MedicalDocumentsCard: () => null,
}))
vi.mock("@/components/consultation-room", () => ({
  ConsultationRoom: () => null,
}))
vi.mock("@/hooks/use-video", () => ({
  useJoinRoom: () => ({ mutate: vi.fn(), isPending: false }),
  useEndRoom: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock("@workspace/ui/components/toast", () => ({
  toast: Object.assign(vi.fn(), { dismiss: vi.fn() }),
}))

function renderCompletedAppointment() {
  setTrpcHandlers({
    appointments: {
      findOne: {
        query: () => ({
          id: "apt-1",
          type: "VIDEO",
          status: "COMPLETED",
          startTime: new Date("2027-01-02T02:00:00Z"),
          endTime: new Date("2027-01-02T02:30:00Z"),
          patient: { id: "patient-1", name: "Test Patient" },
        }),
      },
    },
    records: {
      byAppointment: {
        query: () => {
          throw Object.assign(new Error("Consultation not found"), {
            data: { code: "NOT_FOUND" },
          })
        },
      },
      myRecords: { query: () => ({ items: [] }) },
      myPrescriptions: { query: () => ({ items: [] }) },
      create: { mutation: () => ({ id: "chart-1" }) },
    },
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <DoctorConsultationDetailPage />
    </QueryClientProvider>,
  )
}

describe("after-visit charting", () => {
  it("publishes only after the doctor confirms a completed appointment's chart", async () => {
    renderCompletedAppointment()
    const user = userEvent.setup()
    const followUp = await screen.findByLabelText(/recommended follow-up date/i)
    expect(followUp).toBeDisabled()
    await user.type(
      screen.getByLabelText(/diagnostic assessment/i),
      "Clinical assessment",
    )
    await user.type(
      screen.getByLabelText(/instructions for the patient/i),
      "Bring your test results next time.",
    )
    expect(followUp).toBeEnabled()
    await user.type(followUp, "2027-01-09")
    await user.click(
      screen.getByRole("button", { name: /complete & submit chart/i }),
    )

    const dialog = await screen.findByRole("dialog", {
      name: /finalize clinical record/i,
    })
    expect(dialog).toHaveAccessibleDescription(/summary will be published/i)
    expect(getLastTrpcCall("records.create")).toBeUndefined()

    await user.click(
      within(dialog).getByRole("button", { name: /yes, finalize chart/i }),
    )
    await waitFor(() =>
      expect(getLastTrpcCall("records.create")?.input).toMatchObject({
        appointmentId: "apt-1",
        diagnosis: "Clinical assessment",
        afterVisitSummary: {
          instructions: "Bring your test results next time.",
          followUpDate: "2027-01-09",
        },
      }),
    )
  })

  it("preserves charting with prescriptions when the summary is omitted", async () => {
    renderCompletedAppointment()
    const user = userEvent.setup()
    await user.type(
      await screen.findByLabelText(/diagnostic assessment/i),
      "Clinical assessment",
    )
    await user.type(
      screen.getByLabelText(/subjective & objective/i),
      "Chart notes",
    )
    await user.type(
      screen.getByLabelText(/treatment plan & instructions/i),
      "Clinical plan",
    )

    const addDraft = async (name: string) => {
      await user.type(screen.getByLabelText(/medication name/i), name)
      await user.type(screen.getByLabelText(/dosage/i), "One unit")
      await user.type(screen.getByLabelText(/frequency/i), "Daily")
      await user.type(screen.getByLabelText(/duration/i), "One week")
      await user.type(
        screen.getByLabelText(/specific instructions/i),
        "See chart",
      )
      await user.click(screen.getByRole("button", { name: "Add Medication" }))
    }
    await addDraft("Draft to remove")
    await addDraft("Draft to keep")
    await user.click(
      screen.getByRole("button", { name: "Remove Draft to remove" }),
    )
    expect(screen.queryByText(/draft to remove/i)).not.toBeInTheDocument()

    const submit = screen.getByRole("button", {
      name: /complete & submit chart/i,
    })
    await user.click(submit)
    const finalizeDialog = () =>
      screen.findByRole("dialog", {
        name: /finalize clinical record/i,
      })
    await user.click(
      within(await finalizeDialog()).getByRole("button", {
        name: "Review Again",
      }),
    )
    expect(getLastTrpcCall("records.create")).toBeUndefined()

    await user.click(submit)
    const dialog = await finalizeDialog()
    expect(dialog).not.toHaveAccessibleDescription(/summary will be published/i)
    await user.click(
      within(dialog).getByRole("button", { name: /yes, finalize chart/i }),
    )

    await waitFor(() =>
      expect(getLastTrpcCall("records.create")?.input).toMatchObject({
        appointmentId: "apt-1",
        doctorNotes: "Chart notes",
        plan: "Clinical plan",
        afterVisitSummary: undefined,
        prescriptions: [
          {
            medicationName: "Draft to keep",
            dosage: "One unit",
            frequency: "Daily",
            duration: "One week",
            instructions: "See chart",
          },
        ],
      }),
    )
  })
})
