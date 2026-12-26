import { ForbiddenException, NotFoundException } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import { createPrisma8Mock, type Prisma8Mock } from "@test/mocks/prisma8"
import { SocketService } from "../notifications/socket.service"
import { PrismaService } from "../prisma/prisma.service"
import { ChatService } from "./chat.service"

describe("Chat authorization security", () => {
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

  describe("sendMessage without appointment relationship", () => {
    it("should throw ForbiddenException when no appointment links the two users", async () => {
      prisma.orm.public.User.first.mockResolvedValue({ id: "receiver-id" })
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(
        service.sendMessage("sender-id", "receiver-id", "Hello"),
      ).rejects.toThrow(ForbiddenException)
    })

    it("should throw ForbiddenException when receiver does not exist", async () => {
      prisma.orm.public.User.first.mockResolvedValue(null)

      await expect(
        service.sendMessage("sender-id", "missing", "Hello"),
      ).rejects.toThrow(NotFoundException)
    })

    it("should allow messages when an active appointment exists", async () => {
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
    })
  })

  describe("getConversation without appointment relationship", () => {
    it("should throw ForbiddenException when no appointment links the users", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(service.getConversation("user-a", "user-b")).rejects.toThrow(
        ForbiddenException,
      )
    })

    it("should return messages when an appointment exists", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue({ id: "appt-1" })
      prisma.orm.public.ChatMessage.all.mockResolvedValue([
        { id: "m1", content: "Hi", senderId: "u1", receiverId: "u2" },
      ])

      const result = await service.getConversation("u1", "u2")

      expect(result).toHaveLength(1)
    })
  })

  describe("markAsRead without appointment relationship", () => {
    it("should throw ForbiddenException when no appointment links the users", async () => {
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(service.markAsRead("user-a", "user-b")).rejects.toThrow(
        ForbiddenException,
      )
    })
  })
})
