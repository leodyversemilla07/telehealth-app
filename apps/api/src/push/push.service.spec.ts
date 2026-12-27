import { ConfigService } from "@nestjs/config"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryWhere,
} from "@test/mocks/prisma8"
import { sendNotification, setVapidDetails } from "web-push"
import { PrismaService } from "../prisma/prisma.service"
import { PushService } from "./push.service"

jest.mock("web-push", () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn(),
}))

const setVapidDetailsMock = setVapidDetails as jest.Mock
const sendNotificationMock = sendNotification as jest.Mock

describe("PushService", () => {
  let service: PushService
  let prisma: Prisma8Mock

  const dto = {
    endpoint: "https://push.example.com/sub/abc",
    keys: { p256dh: "p256dh-key", auth: "auth-key" },
    userAgent: "Mozilla/5.0",
  }

  beforeEach(async () => {
    prisma = createPrisma8Mock()
    jest.clearAllMocks()

    const configMock = {
      get: jest.fn((key: string) => {
        if (key === "VAPID_PUBLIC_KEY") return "public-key"
        if (key === "VAPID_PRIVATE_KEY") return "private-key"
        return undefined
      }),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PushService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: configMock },
      ],
    }).compile()

    service = module.get<PushService>(PushService)
  })

  describe("onModuleInit", () => {
    it("should configure VAPID when both keys are present", () => {
      service.onModuleInit()

      expect(setVapidDetailsMock).toHaveBeenCalledWith(
        "mailto:admin@telehealth.app",
        "public-key",
        "private-key",
      )
      expect(service.isConfigured()).toBe(true)
    })

    it("should stay disabled without keys", () => {
      jest.replaceProperty(service, "config", {
        get: jest.fn().mockReturnValue(undefined),
      } as unknown as ConfigService)

      service.onModuleInit()

      expect(setVapidDetailsMock).not.toHaveBeenCalled()
      expect(service.isConfigured()).toBe(false)
      expect(service.getVapidPublicKey()).toBeNull()
    })
  })

  describe("subscribe", () => {
    it("should upsert a new subscription when endpoint is free", async () => {
      prisma.orm.public.PushSubscription.first.mockResolvedValue(null)
      prisma.orm.public.PushSubscription.upsert.mockResolvedValue({
        id: "sub-1",
      })

      const result = await service.subscribe("u1", dto)

      expect(result).toEqual({ id: "sub-1" })
      expect(prisma.orm.public.PushSubscription.upsert).toHaveBeenCalledWith({
        create: {
          userId: "u1",
          endpoint: dto.endpoint,
          p256dh: dto.keys.p256dh,
          auth: dto.keys.auth,
          userAgent: dto.userAgent,
        },
        update: {
          userId: "u1",
          p256dh: dto.keys.p256dh,
          auth: dto.keys.auth,
          userAgent: dto.userAgent,
        },
        conflictOn: ["endpoint"],
      })
      expect(
        prisma.orm.public.PushSubscription.deleteFirst,
      ).not.toHaveBeenCalled()
    })

    it("should steal the endpoint from another user", async () => {
      prisma.orm.public.PushSubscription.first.mockResolvedValue({
        userId: "other",
      })
      prisma.orm.public.PushSubscription.upsert.mockResolvedValue({
        id: "sub-2",
      })

      await service.subscribe("u1", dto)

      expect(prisma.orm.public.PushSubscription.deleteFirst).toHaveBeenCalled()
      expect(
        queryWhere(prisma.orm.public.PushSubscription.deleteFirst),
      ).toEqual({ endpoint: dto.endpoint })
    })
  })

  describe("unsubscribe", () => {
    it("should delete matching subscriptions for the user", async () => {
      prisma.orm.public.PushSubscription.deleteAll.mockResolvedValue([
        { id: "sub-1" },
      ])

      const result = await service.unsubscribe("u1", dto.endpoint)

      expect(result).toEqual({ success: true })
      expect(prisma.orm.public.PushSubscription.deleteAll).toHaveBeenCalled()
      expect(queryWhere(prisma.orm.public.PushSubscription.deleteAll)).toEqual({
        userId: "u1",
        endpoint: dto.endpoint,
      })
    })
  })

  describe("sendToUser", () => {
    it("should do nothing when push is not configured", async () => {
      // Fresh service (onModuleInit not called) → vapidConfigured = false
      await service.sendToUser("u1", { title: "Hi" })

      expect(prisma.orm.public.PushSubscription.all).not.toHaveBeenCalled()
    })

    it("should do nothing when the user has no subscriptions", async () => {
      service.onModuleInit() // configure VAPID with the mocked keys
      prisma.orm.public.PushSubscription.all.mockResolvedValue([])

      await service.sendToUser("u1", { title: "Hi" })

      expect(sendNotificationMock).not.toHaveBeenCalled()
    })

    it("should send a JSON payload to every subscription", async () => {
      service.onModuleInit()
      sendNotificationMock.mockResolvedValue({})
      prisma.orm.public.PushSubscription.all.mockResolvedValue([
        {
          endpoint: "https://push.example.com/sub/1",
          p256dh: "p1",
          auth: "a1",
        },
        {
          endpoint: "https://push.example.com/sub/2",
          p256dh: "p2",
          auth: "a2",
        },
      ])

      await service.sendToUser("u1", { title: "Hi", body: "Body", url: "/x" })

      expect(sendNotificationMock).toHaveBeenCalledTimes(2)
      expect(sendNotificationMock).toHaveBeenCalledWith(
        {
          endpoint: "https://push.example.com/sub/1",
          keys: { p256dh: "p1", auth: "a1" },
        },
        JSON.stringify({ title: "Hi", body: "Body", url: "/x" }),
      )
    })

    it("should remove subscriptions that reject with 410 Gone", async () => {
      service.onModuleInit()
      sendNotificationMock
        .mockRejectedValueOnce({ statusCode: 410 })
        .mockResolvedValueOnce({})
      prisma.orm.public.PushSubscription.all.mockResolvedValue([
        {
          endpoint: "https://push.example.com/sub/stale",
          p256dh: "p",
          auth: "a",
        },
        {
          endpoint: "https://push.example.com/sub/live",
          p256dh: "p",
          auth: "a",
        },
      ])
      prisma.orm.public.PushSubscription.deleteAll.mockResolvedValue([
        { endpoint: "https://push.example.com/sub/stale" },
      ])

      await service.sendToUser("u1", { title: "Hi" })

      expect(prisma.orm.public.PushSubscription.deleteAll).toHaveBeenCalled()
      expect(queryWhere(prisma.orm.public.PushSubscription.deleteAll)).toEqual({
        endpoint: { in: ["https://push.example.com/sub/stale"] },
      })
    })

    it("should ignore non-410 failures", async () => {
      service.onModuleInit()
      sendNotificationMock.mockRejectedValueOnce(new Error("network"))
      prisma.orm.public.PushSubscription.all.mockResolvedValue([
        { endpoint: "https://push.example.com/sub/x", p256dh: "p", auth: "a" },
      ])

      await service.sendToUser("u1", { title: "Hi" })

      expect(
        prisma.orm.public.PushSubscription.deleteAll,
      ).not.toHaveBeenCalled()
    })
  })
})
