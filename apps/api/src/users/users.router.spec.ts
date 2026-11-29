import type { AuthedTrpcContext } from "../trpc/context.types"
import { UsersRouter } from "./users.router"
import { UsersService } from "./users.service"

describe("UsersRouter", () => {
  let router: UsersRouter
  let service: {
    updateProfile: jest.Mock
    getActiveSessions: jest.Mock
    revokeSession: jest.Mock
    revokeOtherSessions: jest.Mock
    deleteAccount: jest.Mock
  }

  const ctx = {
    user: { id: "user-1", role: "PATIENT", email: "p@test.ph" },
    session: { session: { id: "sess-1", expiresAt: new Date() } },
  } as unknown as AuthedTrpcContext

  beforeEach(() => {
    service = {
      updateProfile: jest.fn().mockResolvedValue({ id: "user-1" }),
      getActiveSessions: jest.fn().mockResolvedValue([]),
      revokeSession: jest.fn().mockResolvedValue({ success: true }),
      revokeOtherSessions: jest.fn().mockResolvedValue({ success: true }),
      deleteAccount: jest.fn().mockResolvedValue({ success: true }),
    }
    router = new UsersRouter(service as unknown as UsersService)
  })

  it("me returns the signed-in user and the current session id", async () => {
    const result = await router.me(ctx)
    expect(result.user.id).toBe("user-1")
    expect(result.session.id).toBe("sess-1")
    expect(result.session.expiresAt).toBeInstanceOf(Date)
  })

  it("updateMe delegates with the session identity", async () => {
    await router.updateMe(ctx, { firstName: "Ada" })
    expect(service.updateProfile).toHaveBeenCalledWith(
      "user-1",
      "user-1",
      "PATIENT",
      {
        firstName: "Ada",
        middleName: undefined,
        lastName: undefined,
        image: undefined,
      },
    )
  })

  it("sessions delegates with the current session id", async () => {
    await router.sessions(ctx)
    expect(service.getActiveSessions).toHaveBeenCalledWith("user-1", "sess-1")
  })

  it("revokeSession delegates with the session id", async () => {
    await router.revokeSession(ctx, { id: "sess-2" })
    expect(service.revokeSession).toHaveBeenCalledWith("user-1", "sess-2")
  })

  it("revokeOtherSessions delegates with the current session id", async () => {
    await expect(router.revokeOtherSessions(ctx)).resolves.toEqual({
      success: true,
    })
    expect(service.revokeOtherSessions).toHaveBeenCalledWith("user-1", "sess-1")
  })

  it("deleteAccount passes only the authenticated user id", async () => {
    await router.deleteAccount(ctx)
    expect(service.deleteAccount).toHaveBeenCalledWith("user-1")
  })
})
