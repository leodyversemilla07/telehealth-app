import type { AuthedTrpcContext } from "../trpc/context.types"
import { AdminRouter } from "./admin.router"
import { AdminService } from "./admin.service"

describe("AdminRouter", () => {
  let router: AdminRouter
  let service: {
    getDashboardStats: jest.Mock
    getReports: jest.Mock
    listUsers: jest.Mock
    getUser: jest.Mock
    updateUser: jest.Mock
    banUser: jest.Mock
    unbanUser: jest.Mock
    setRole: jest.Mock
    listAllDoctors: jest.Mock
    approveDoctor: jest.Mock
    rejectDoctor: jest.Mock
    verifyDoctor: jest.Mock
    unverifyDoctor: jest.Mock
  }

  const ctx = {
    user: { id: "admin-1", role: "ADMIN" },
  } as unknown as AuthedTrpcContext

  beforeEach(() => {
    service = {
      getDashboardStats: jest.fn().mockResolvedValue({ totalUsers: 1 }),
      getReports: jest.fn().mockResolvedValue({ totalAppointments: 5 }),
      listUsers: jest.fn().mockResolvedValue({ items: [], total: 0 }),
      getUser: jest.fn().mockResolvedValue({ id: "u1" }),
      updateUser: jest.fn().mockResolvedValue({ id: "u1" }),
      banUser: jest.fn().mockResolvedValue({ id: "u1" }),
      unbanUser: jest.fn().mockResolvedValue({ id: "u1" }),
      setRole: jest.fn().mockResolvedValue({ id: "u1", role: "DOCTOR" }),
      listAllDoctors: jest.fn().mockResolvedValue({ items: [], total: 0 }),
      approveDoctor: jest.fn().mockResolvedValue({ id: "doc-1" }),
      rejectDoctor: jest.fn().mockResolvedValue({ id: "doc-1" }),
      verifyDoctor: jest.fn().mockResolvedValue({ id: "doc-1" }),
      unverifyDoctor: jest.fn().mockResolvedValue({ id: "doc-1" }),
    }
    router = new AdminRouter(service as unknown as AdminService)
  })

  it("dashboard delegates to the service", async () => {
    await expect(router.dashboard()).resolves.toEqual({ totalUsers: 1 })
    expect(service.getDashboardStats).toHaveBeenCalled()
  })

  it("reports delegates to the service without a date range", async () => {
    await expect(router.reports({})).resolves.toEqual({
      totalAppointments: 5,
    })
    expect(service.getReports).toHaveBeenCalledWith(undefined, undefined)
  })

  it("reports passes the PHT date range through", async () => {
    await router.reports({
      from: "2026-11-01",
      to: "2026-11-30",
    })
    expect(service.getReports).toHaveBeenCalledWith("2026-11-01", "2026-11-30")
  })

  it("listUsers passes pagination and filters through", async () => {
    await router.listUsers({
      limit: 10,
      offset: 5,
      search: "alice",
      role: "PATIENT",
    })
    expect(service.listUsers).toHaveBeenCalledWith(10, 5, {
      search: "alice",
      role: "PATIENT",
    })
  })

  it("listUsers defaults pagination and filters when omitted", async () => {
    await router.listUsers({})
    expect(service.listUsers).toHaveBeenCalledWith(undefined, undefined, {
      search: undefined,
      role: undefined,
    })
  })

  it("getUser delegates with the input id", async () => {
    await expect(router.getUser({ id: "u1" })).resolves.toEqual({ id: "u1" })
    expect(service.getUser).toHaveBeenCalledWith("u1")
  })

  it("updateUser passes the acting admin through", async () => {
    await router.updateUser(ctx, { id: "u1", name: "New" })
    expect(service.updateUser).toHaveBeenCalledWith("u1", "admin-1", "ADMIN", {
      name: "New",
      image: undefined,
    })
  })

  it("banUser converts expiresAt to a Date and passes the reason", async () => {
    await router.banUser(ctx, {
      id: "u1",
      reason: "spam",
      expiresAt: "2026-12-31T00:00:00Z",
    })
    expect(service.banUser).toHaveBeenCalledWith("admin-1", "u1", {
      reason: "spam",
      expiresAt: new Date("2026-12-31T00:00:00Z"),
    })
  })

  it("banUser leaves expiresAt undefined when absent", async () => {
    await router.banUser(ctx, { id: "u1", reason: "spam" })
    expect(service.banUser).toHaveBeenCalledWith("admin-1", "u1", {
      reason: "spam",
      expiresAt: undefined,
    })
  })

  it("unbanUser delegates with the admin id", async () => {
    await router.unbanUser(ctx, { id: "u1" })
    expect(service.unbanUser).toHaveBeenCalledWith("admin-1", "u1")
  })

  it("setRole delegates with the target role", async () => {
    const result = await router.setRole(ctx, { id: "u1", role: "DOCTOR" })
    expect(result).toEqual({ id: "u1", role: "DOCTOR" })
    expect(service.setRole).toHaveBeenCalledWith("admin-1", "u1", "DOCTOR")
  })

  it("listAllDoctors passes pagination and filters through", async () => {
    await router.listAllDoctors({
      limit: 25,
      offset: 0,
      search: "santos",
      status: "PENDING",
    })
    expect(service.listAllDoctors).toHaveBeenCalledWith(25, 0, {
      search: "santos",
      status: "PENDING",
    })
  })

  it("approveDoctor delegates with the admin id", async () => {
    await router.approveDoctor(ctx, { id: "doc-1" })
    expect(service.approveDoctor).toHaveBeenCalledWith("doc-1", "admin-1")
  })

  it("rejectDoctor passes the reason through", async () => {
    await router.rejectDoctor(ctx, {
      id: "doc-1",
      reason: "Incomplete PRC license",
    })
    expect(service.rejectDoctor).toHaveBeenCalledWith(
      "doc-1",
      "admin-1",
      "Incomplete PRC license",
    )
  })

  it("verifyDoctor delegates with the admin id", async () => {
    await router.verifyDoctor(ctx, { id: "doc-1" })
    expect(service.verifyDoctor).toHaveBeenCalledWith("doc-1", "admin-1")
  })

  it("unverifyDoctor delegates with the admin id", async () => {
    await router.unverifyDoctor(ctx, { id: "doc-1" })
    expect(service.unverifyDoctor).toHaveBeenCalledWith("doc-1", "admin-1")
  })
})
