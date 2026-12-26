import { ForbiddenException, NotFoundException } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryInclude,
  queryLimit,
  queryWhere,
} from "@test/mocks/prisma8"
import { SocketService } from "../notifications/socket.service"
import { PrismaService } from "../prisma/prisma.service"
import { ChatService } from "./chat.service"

describe("ChatService", () => {
  let service: ChatService
  let prisma: Prisma8Mock

  beforeEach(async () => {
    const prismaMock = createPrisma8Mock()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatService,
        {
          provide: PrismaService,
          useValue: prismaMock as unknown as PrismaService,
        },
        {
          provide: SocketService,
          useValue: { emitToUser: jest.fn() },
        },
      ],
    }).compile()

    service = module.get<ChatService>(ChatService)
    prisma = module.get<PrismaService>(PrismaService) as unknown as Prisma8Mock
  })

  describe("sendMessage", () => {
    it("should throw when receiver is not found", async () => {
      prisma.orm.public.User.first.mockResolvedValue(null)

      await expect(
        service.sendMessage("sender-id", "missing-receiver", "Hello"),
      ).rejects.toThrow(NotFoundException)
    })

    it("should create a message when receiver exists", async () => {
      prisma.orm.public.User.first.mockResolvedValue({ id: "receiver-id" })
      prisma.orm.public.Appointment.first.mockResolvedValue({ id: "appt-1" })
      prisma.orm.public.ChatMessage.create.mockResolvedValue({
        id: "msg-1",
        senderId: "sender-id",
        receiverId: "receiver-id",
        content: "Hello",
        createdAt: new Date(),
      })

      const result = await service.sendMessage(
        "sender-id",
        "receiver-id",
        "Hello",
      )

      expect(result).toEqual(expect.objectContaining({ id: "msg-1" }))
      expect(prisma.orm.public.ChatMessage.create).toHaveBeenCalledWith({
        senderId: "sender-id",
        receiverId: "receiver-id",
        content: "Hello",
        appointmentId: null,
      })
      expect(queryInclude(prisma.orm.public.ChatMessage.create)).toEqual({
        sender: { select: ["id", "name", "email", "image"] },
        receiver: { select: ["id", "name", "email"] },
      })
    })

    it("should include appointmentId when provided", async () => {
      prisma.orm.public.User.first.mockResolvedValue({ id: "receiver-id" })
      prisma.orm.public.Appointment.first.mockResolvedValue({ id: "appt-1" })
      prisma.orm.public.ChatMessage.create.mockResolvedValue({ id: "msg-2" })

      await service.sendMessage("sender-id", "receiver-id", "Hello", "appt-1")

      expect(prisma.orm.public.ChatMessage.create).toHaveBeenCalledWith(
        expect.objectContaining({ appointmentId: "appt-1" }),
      )
    })

    it("should reject messages outside appointment relationships", async () => {
      prisma.orm.public.User.first.mockResolvedValue({ id: "receiver-id" })
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(
        service.sendMessage("sender-id", "receiver-id", "Hello"),
      ).rejects.toThrow(ForbiddenException)
    })
  })

  describe("getConversation", () => {
    it("should return messages between two users", async () => {
      const messages = [
        { id: "m1", content: "Hi", senderId: "u1", receiverId: "u2" },
        { id: "m2", content: "Hello", senderId: "u2", receiverId: "u1" },
      ]
      prisma.orm.public.Appointment.first.mockResolvedValue({ id: "appt-1" })
      prisma.orm.public.ChatMessage.all.mockResolvedValue(messages)

      const result = await service.getConversation("u1", "u2")

      expect(result).toHaveLength(2)
      expect(queryLimit(prisma.orm.public.ChatMessage.all)).toBe(50)
      expect(queryWhere(prisma.orm.public.ChatMessage.all)).toEqual({
        OR: [
          { AND: [{ senderId: "u1" }, { receiverId: "u2" }] },
          { AND: [{ senderId: "u2" }, { receiverId: "u1" }] },
        ],
      })
    })

    it("should respect custom limit", async () => {
      prisma.orm.public.ChatMessage.all.mockResolvedValue([])
      prisma.orm.public.Appointment.first.mockResolvedValue({ id: "appt-1" })

      await service.getConversation("u1", "u2", 10)

      expect(queryLimit(prisma.orm.public.ChatMessage.all)).toBe(10)
    })
  })

  describe("getConversations", () => {
    it("should return empty array when no conversations", async () => {
      prisma.orm.public.ChatMessage.all
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])

      const result = await service.getConversations("u1")

      expect(result).toEqual([])
    })

    it("should return sorted conversations with unread counts", async () => {
      // First two `all` calls: sent + received distinct ids
      prisma.orm.public.ChatMessage.all
        .mockResolvedValueOnce([{ receiverId: "u2" }])
        .mockResolvedValueOnce([])
      // Raw query: last messages per conversation
      prisma.query.mockResolvedValue([
        {
          id: "m1",
          content: "Last",
          senderId: "u2",
          receiverId: "u1",
          createdAt: new Date("2026-06-01"),
          senderName: "Dr. Smith",
          senderEmail: "smith@test.com",
          senderImage: null,
        },
      ])
      prisma.orm.public.ChatMessage.aggregate.mockResolvedValue([
        { senderId: "u2", count: 2 },
      ])
      prisma.orm.public.User.all.mockResolvedValue([
        { id: "u2", name: "Dr. Smith", email: "smith@test.com", image: null },
      ])

      const result = await service.getConversations("u1")

      expect(result).toHaveLength(1)
      expect(result[0]?.unreadCount).toBe(2)
      expect(result[0]?.otherUser?.name).toBe("Dr. Smith")
    })
  })

  describe("markAsRead", () => {
    it("should update unread messages as read", async () => {
      prisma.orm.public.ChatMessage.updateAndCount.mockResolvedValue(3)
      prisma.orm.public.Appointment.first.mockResolvedValue({ id: "appt-1" })

      const result = await service.markAsRead("current-user", "sender-user")

      expect(result).toEqual({ count: 3 })
      expect(prisma.orm.public.ChatMessage.updateAndCount).toHaveBeenCalledWith(
        { isRead: true },
      )
      expect(queryWhere(prisma.orm.public.ChatMessage.updateAndCount)).toEqual({
        senderId: "sender-user",
        receiverId: "current-user",
        isRead: false,
      })
    })
  })

  describe("getUnreadCount", () => {
    it("should return the count of unread messages", async () => {
      prisma.orm.public.ChatMessage.aggregate.mockResolvedValue({ count: 5 })

      const result = await service.getUnreadCount("u1")

      expect(result).toEqual({ count: 5 })
      expect(queryWhere(prisma.orm.public.ChatMessage.aggregate)).toEqual({
        receiverId: "u1",
        isRead: false,
      })
    })
  })
})
