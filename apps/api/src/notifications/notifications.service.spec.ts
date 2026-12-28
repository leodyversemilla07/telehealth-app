import { NotFoundException } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryLimit,
  queryOffset,
  queryOrderBy,
  queryWhere,
} from "@test/mocks/prisma8"
import type { Mock } from "vitest"
import { PrismaService } from "../prisma/prisma.service"
import { PushService } from "../push/push.service"
import { NotificationsService } from "./notifications.service"
import { SocketService } from "./socket.service"

describe("NotificationsService", () => {
  let service: NotificationsService
  let prismaMock: Prisma8Mock
  let socket: { emitToUser: Mock }
  let push: { sendToUser: Mock }

  const notification = () => prismaMock.orm.public.Notification
  const notificationPreference = () =>
    prismaMock.orm.public.NotificationPreference

  beforeEach(async () => {
    prismaMock = createPrisma8Mock()
    const socketMock = { emitToUser: vi.fn() }
    const pushMock = { sendToUser: vi.fn().mockResolvedValue(undefined) }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: SocketService, useValue: socketMock },
        { provide: PushService, useValue: pushMock },
      ],
    }).compile()

    service = module.get<NotificationsService>(NotificationsService)
    socket = socketMock
    push = pushMock
  })

  describe("getNotifications", () => {
    it("should return paginated notifications", async () => {
      notification().all.mockResolvedValue([{ id: "n1" }])
      notification().aggregate.mockResolvedValue({ count: 1 })

      const result = await service.getNotifications("u1", {
        limit: 10,
        offset: 0,
      })

      expect(result.items).toHaveLength(1)
      expect(result.total).toBe(1)
      expect(result.limit).toBe(10)
      expect(result.offset).toBe(0)
      expect(queryWhere(notification().all)).toEqual({ userId: "u1" })
      expect(queryWhere(notification().aggregate)).toEqual({ userId: "u1" })
      expect(queryOrderBy(notification().all)).toEqual({ createdAt: "desc" })
      expect(queryLimit(notification().all)).toBe(10)
      expect(queryOffset(notification().all)).toBe(0)
    })

    it("should apply default pagination when not provided", async () => {
      notification().all.mockResolvedValue([])
      notification().aggregate.mockResolvedValue({ count: 0 })

      await service.getNotifications("u1", {})

      expect(queryLimit(notification().all)).toBe(50)
      expect(queryOffset(notification().all)).toBe(0)
      expect(queryWhere(notification().all)).toEqual({ userId: "u1" })
    })
  })

  describe("getUnreadCount", () => {
    it("should return unread count", async () => {
      notification().aggregate.mockResolvedValue({ count: 3 })

      const result = await service.getUnreadCount("u1")

      expect(result).toEqual({ count: 3 })
      expect(queryWhere(notification().aggregate)).toEqual({
        userId: "u1",
        isRead: false,
      })
    })
  })

  describe("markAsRead", () => {
    it("should throw NotFoundException when notification not found", async () => {
      notification().first.mockResolvedValue(null)

      await expect(service.markAsRead("u1", "n1")).rejects.toThrow(
        NotFoundException,
      )
      expect(queryWhere(notification().first)).toEqual({ id: "n1" })
    })

    it("should throw NotFoundException when notification belongs to another user", async () => {
      notification().first.mockResolvedValue({
        id: "n1",
        userId: "other-user",
      })

      await expect(service.markAsRead("u1", "n1")).rejects.toThrow(
        NotFoundException,
      )
    })

    it("should return notification unchanged if already read", async () => {
      const notif = { id: "n1", userId: "u1", isRead: true }
      notification().first.mockResolvedValue(notif)

      const result = await service.markAsRead("u1", "n1")

      expect(result).toEqual(notif)
      expect(notification().updateFirst).not.toHaveBeenCalled()
    })

    it("should mark as read and set readAt", async () => {
      notification().first.mockResolvedValue({
        id: "n1",
        userId: "u1",
        isRead: false,
      })
      notification().updateFirst.mockResolvedValue({
        id: "n1",
        isRead: true,
        readAt: new Date(),
      })

      const result = await service.markAsRead("u1", "n1")

      expect(result).toEqual(expect.objectContaining({ isRead: true }))
      expect(queryWhere(notification().updateFirst)).toEqual({ id: "n1" })
      expect(notification().updateFirst).toHaveBeenCalledWith(
        expect.objectContaining({ isRead: true, readAt: expect.any(Date) }),
      )
    })
  })

  describe("markAllAsRead", () => {
    it("should mark all user notifications as read", async () => {
      notification().updateAll.mockResolvedValue([{ id: "n1" }])

      const result = await service.markAllAsRead("u1")

      expect(result).toEqual({ success: true })
      expect(queryWhere(notification().updateAll)).toEqual({
        userId: "u1",
        isRead: false,
      })
      expect(notification().updateAll).toHaveBeenCalledWith(
        expect.objectContaining({ isRead: true, readAt: expect.any(Date) }),
      )
    })
  })

  describe("createNotification", () => {
    it("should create notification and emit via websocket", async () => {
      notificationPreference().first.mockResolvedValue(null)
      notification().create.mockResolvedValue({
        id: "n1",
        userId: "u1",
        type: "APPOINTMENT_REMINDER",
        title: "Reminder",
        body: "Your appointment is tomorrow",
      })

      const result = await service.createNotification(
        "u1",
        "APPOINTMENT_REMINDER",
        "Reminder",
        "Your appointment is tomorrow",
      )

      expect(result).toEqual(expect.objectContaining({ id: "n1" }))
      expect(notification().create).toHaveBeenCalledWith({
        userId: "u1",
        type: "APPOINTMENT_REMINDER",
        title: "Reminder",
        body: "Your appointment is tomorrow",
      })
      expect(socket.emitToUser).toHaveBeenCalledWith(
        "u1",
        "notification",
        expect.objectContaining({ id: "n1" }),
      )
      expect(push.sendToUser).toHaveBeenCalledWith("u1", {
        title: "Reminder",
        body: "Your appointment is tomorrow",
      })
    })

    it("should persist and include an optional URL in browser push payloads", async () => {
      notificationPreference().first.mockResolvedValue(null)
      notification().create.mockResolvedValue({
        id: "n3",
        userId: "u1",
        type: "APPOINTMENT_CONFIRMATION",
        title: "Appointment Booked Successfully",
        url: "/patient/appointments/appt-1",
      })

      await service.createNotification(
        "u1",
        "APPOINTMENT_CONFIRMATION",
        "Appointment Booked Successfully",
        "Booked",
        "/patient/appointments/appt-1",
      )

      expect(notification().create).toHaveBeenCalledWith({
        userId: "u1",
        type: "APPOINTMENT_CONFIRMATION",
        title: "Appointment Booked Successfully",
        body: "Booked",
        url: "/patient/appointments/appt-1",
      })
      expect(push.sendToUser).toHaveBeenCalledWith("u1", {
        title: "Appointment Booked Successfully",
        body: "Booked",
        url: "/patient/appointments/appt-1",
      })
    })

    it("should create notification without body", async () => {
      notificationPreference().first.mockResolvedValue(null)
      notification().create.mockResolvedValue({
        id: "n2",
        userId: "u1",
        type: "SYSTEM",
        title: "Alert",
      })

      await service.createNotification("u1", "SYSTEM", "Alert")

      expect(notification().create).toHaveBeenCalledWith({
        userId: "u1",
        type: "SYSTEM",
        title: "Alert",
        body: undefined,
      })
      expect(push.sendToUser).toHaveBeenCalledWith("u1", {
        title: "Alert",
        body: undefined,
      })
    })
  })
})
