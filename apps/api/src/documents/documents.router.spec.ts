import type { Mock } from "vitest"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { DocumentsRouter } from "./documents.router"
import { DocumentsService } from "./documents.service"

describe("DocumentsRouter", () => {
  let router: DocumentsRouter
  let service: {
    listForAppointment: Mock
    listForUser: Mock
  }

  const ctx = {
    user: { id: "user-1", role: "PATIENT" },
  } as unknown as AuthedTrpcContext

  beforeEach(() => {
    service = {
      listForAppointment: vi.fn().mockResolvedValue([]),
      listForUser: vi.fn().mockResolvedValue([]),
    }
    router = new DocumentsRouter(service as unknown as DocumentsService)
  })

  it("byAppointment delegates with the appointment id", async () => {
    await router.byAppointment(ctx, "apt-1")
    expect(service.listForAppointment).toHaveBeenCalledWith(
      "user-1",
      "PATIENT",
      "apt-1",
    )
  })

  it("mine delegates for the signed-in user", async () => {
    await router.mine(ctx)
    expect(service.listForUser).toHaveBeenCalledWith("user-1", "PATIENT")
  })
})
