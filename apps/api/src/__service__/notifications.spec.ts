import { NotFoundException } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryLimit,
  queryOffset,
  queryWhere,
} from "@test/mocks/prisma8"
import type { Mock } from "vitest"
import { NotificationsService } from "../notifications/notifications.service"
import { SocketService } from "../notifications/socket.service"
import { PrismaService } from "../prisma/prisma.service"
import { PushService } from "../push/push.service"

describe("NotificationsService (service-level, mocked Prisma)", () => {
  let service: NotificationsService
  let prismaMock: Prisma8Mock
  let socket: { emitToUser: Mock }
  let push: { sendToUser: Mock }

  const notification = () => prismaMock.orm.public.Notification
  const notificationPreference = () =>
    prismaMock.orm.public.NotificationPreference

  beforeEach(async () => {
    prismaMock = createPrisma8Mock()
    socket = { emitToUser: vi.fn() }
    push = { sendToUser: vi.fn().mockResolvedValue(undefined) }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: SocketService, useValue: socket },
        { provide: PushService, useValue: push },
      ],
    }).compile()

    service = module.get(NotificationsService)
  })

  describe("getNotifications()", () => {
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

  describe("getUnreadCount()", () => {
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

  describe("markAsRead()", () => {
    it("should throw NotFoundException when notification not found", async () => {
      notification().first.mockResolvedValue(null)

      await expect(service.markAsRead("u1", "n1")).rejects.toThrow(
        NotFoundException,
      )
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

  describe("markAllAsRead()", () => {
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

  describe("getPreferences()", () => {
    it("should return defaults when no preferences exist", async () => {
      notificationPreference().first.mockResolvedValue(null)

      const result = await service.getPreferences("u1")

      expect(result).toEqual({
        appointmentReminder: true,
        appointmentConfirmation: true,
        appointmentCancelled: true,
        newMessage: true,
        scheduleUpdated: true,
        system: true,
        pushEnabled: true,
      })
      expect(queryWhere(notificationPreference().first)).toEqual({
        userId: "u1",
      })
    })

    it("should return existing preferences", async () => {
      const prefs = {
        userId: "u1",
        appointmentReminder: false,
        appointmentConfirmation: true,
        appointmentCancelled: true,
        newMessage: true,
        scheduleUpdated: false,
        system: true,
        pushEnabled: true,
      }
      notificationPreference().first.mockResolvedValue(prefs)

      const result = await service.getPreferences("u1")

      expect(result).toEqual(prefs)
      expect(queryWhere(notificationPreference().first)).toEqual({
        userId: "u1",
      })
    })
  })

  describe("updatePreferences()", () => {
    it("should upsert preferences", async () => {
      const data = { appointmentReminder: false, pushEnabled: false }
      notificationPreference().upsert.mockResolvedValue({
        userId: "u1",
        ...data,
      })

      const result = await service.updatePreferences("u1", data)

      expect(result).toEqual(expect.objectContaining(data))
      expect(notificationPreference().upsert).toHaveBeenCalledWith({
        create: { userId: "u1", ...data },
        update: data,
        conflictOn: ["userId"],
      })
    })
  })

  describe("createNotification()", () => {
    it("should create notification and emit via websocket when enabled", async () => {
      notificationPreference().first.mockResolvedValue(null) // defaults → all enabled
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

    it("should skip notification when type preference is disabled", async () => {
      notificationPreference().first.mockResolvedValue({
        appointmentReminder: false,
      })

      const result = await service.createNotification(
        "u1",
        "APPOINTMENT_REMINDER",
        "Reminder",
      )

      expect(result).toBeNull()
      expect(notification().create).not.toHaveBeenCalled()
      expect(socket.emitToUser).not.toHaveBeenCalled()
      expect(push.sendToUser).not.toHaveBeenCalled()
    })

    it("should skip websocket and push when pushEnabled is false", async () => {
      notificationPreference().first.mockResolvedValue({
        pushEnabled: false,
      })
      notification().create.mockResolvedValue({
        id: "n2",
        type: "SYSTEM",
        title: "Alert",
      })

      const result = await service.createNotification("u1", "SYSTEM", "Alert")

      expect(result).not.toBeNull()
      expect(socket.emitToUser).not.toHaveBeenCalled()
      expect(push.sendToUser).not.toHaveBeenCalled()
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
    })
  })
})
