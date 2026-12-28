import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import { createPrisma8Mock, type Prisma8Mock } from "@test/mocks/prisma8"
import type { Mock } from "vitest"
import { ChatService } from "../chat/chat.service"
import { SocketService } from "../notifications/socket.service"
import { PrismaService } from "../prisma/prisma.service"

describe("ChatService (service-level, mocked Prisma)", () => {
  let service: ChatService
  let prisma: Prisma8Mock
  let socket: { emitToUser: Mock }

  beforeEach(async () => {
    prisma = createPrisma8Mock()
    socket = { emitToUser: vi.fn() }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatService,
        {
          provide: PrismaService,
          useValue: prisma as unknown as PrismaService,
        },
        { provide: SocketService, useValue: socket },
      ],
    }).compile()

    service = module.get(ChatService)
  })

  describe("sendMessage()", () => {
    it("should throw NotFoundException if receiver not found", async () => {
      prisma.orm.public.User.first.mockResolvedValue(null)

      await expect(
        service.sendMessage("sender-1", "missing", "Hello"),
      ).rejects.toThrow(NotFoundException)
    })

    it("should throw BadRequestException when sending to self", async () => {
      prisma.orm.public.User.first.mockResolvedValue({ id: "sender-1" })

      await expect(
        service.sendMessage("sender-1", "sender-1", "Hello"),
      ).rejects.toThrow(BadRequestException)
    })

    it("should throw ForbiddenException if no shared appointment exists", async () => {
      prisma.orm.public.User.first.mockResolvedValue({ id: "receiver-1" })
      prisma.orm.public.Appointment.first.mockResolvedValue(null)

      await expect(
        service.sendMessage("sender-1", "receiver-1", "Hello"),
      ).rejects.toThrow(ForbiddenException)
    })

    it("should create message and emit via socket when authorized", async () => {
      prisma.orm.public.User.first.mockResolvedValue({ id: "receiver-1" })
      prisma.orm.public.Appointment.first.mockResolvedValue({ id: "appt-1" })
      prisma.orm.public.ChatMessage.create.mockResolvedValue({
        id: "msg-1",
        senderId: "sender-1",
        receiverId: "receiver-1",
        content: "Hello",
      })

      const result = await service.sendMessage(
        "sender-1",
        "receiver-1",
        "Hello",
      )

      expect(result.id).toBe("msg-1")
      expect(prisma.orm.public.ChatMessage.create).toHaveBeenCalled()
      expect(socket.emitToUser).toHaveBeenCalledTimes(2) // receiver + sender
    })
  })

  describe("getUnreadCount()", () => {
    it("should return unread count", async () => {
      prisma.orm.public.ChatMessage.aggregate.mockResolvedValue({ count: 5 })

      const result = await service.getUnreadCount("user-1")
      expect(result.count).toBe(5)
    })
  })
})
