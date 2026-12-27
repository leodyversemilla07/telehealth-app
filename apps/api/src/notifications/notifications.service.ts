import { Injectable, Logger, NotFoundException } from "@nestjs/common"
import type { NotificationType } from "@telehealth/db"
import { PrismaService } from "../prisma/prisma.service"
import { PushService } from "../push/push.service"
import { SocketService } from "./socket.service"

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name)
  constructor(
    private readonly prisma: PrismaService,
    private readonly socket: SocketService,
    private readonly push: PushService,
  ) {}

  async getNotifications(
    userId: string,
    query: { limit?: number; offset?: number },
  ) {
    const limit = query.limit ?? 50
    const offset = query.offset ?? 0

    const [items, total] = await Promise.all([
      this.prisma.orm.public.Notification.where({ userId })
        .orderBy((notification) => notification.createdAt.desc())
        .limit(limit)
        .offset(offset)
        .all(),
      this.prisma.orm.public.Notification.where({ userId }).aggregate((a) => ({
        count: a.count(),
      })),
    ])

    return { items, total: total.count, limit, offset }
  }

  async getUnreadCount(userId: string) {
    const result = await this.prisma.orm.public.Notification.where({
      userId,
      isRead: false,
    }).aggregate((a) => ({ count: a.count() }))
    return { count: result.count }
  }

  async markAsRead(userId: string, notificationId: string) {
    const notification = await this.prisma.orm.public.Notification.where({
      id: notificationId,
    }).first()

    if (!notification || notification.userId !== userId) {
      throw new NotFoundException("Notification not found")
    }

    if (notification.isRead) {
      return notification
    }

    return this.prisma.orm.public.Notification.where({
      id: notificationId,
    }).updateFirst({ isRead: true, readAt: new Date() })
  }

  async markAllAsRead(userId: string) {
    await this.prisma.orm.public.Notification.where({
      userId,
      isRead: false,
    }).updateAll({ isRead: true, readAt: new Date() })
    return { success: true }
  }

  async getPreferences(userId: string) {
    const prefs = await this.prisma.orm.public.NotificationPreference.where({
      userId,
    }).first()
    if (!prefs) {
      return {
        appointmentReminder: true,
        appointmentConfirmation: true,
        appointmentCancelled: true,
        newMessage: true,
        scheduleUpdated: true,
        system: true,
        pushEnabled: true,
      }
    }
    return prefs
  }

  async updatePreferences(
    userId: string,
    data: {
      appointmentReminder?: boolean
      appointmentConfirmation?: boolean
      appointmentCancelled?: boolean
      newMessage?: boolean
      scheduleUpdated?: boolean
      system?: boolean
      pushEnabled?: boolean
    },
  ) {
    const values = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined),
    )
    return this.prisma.orm.public.NotificationPreference.upsert({
      create: { userId, ...values },
      update: values,
      conflictOn: ["userId"],
    })
  }

  async createNotification(
    userId: string,
    type: NotificationType,
    title: string,
    body?: string,
    url?: string,
  ) {
    // Check user's notification preferences before creating
    const prefs = await this.getPreferences(userId)

    // Map notification type to preference field name
    const typeToPref: Record<string, keyof typeof prefs> = {
      APPOINTMENT_REMINDER: "appointmentReminder",
      APPOINTMENT_CONFIRMATION: "appointmentConfirmation",
      APPOINTMENT_CANCELLED: "appointmentCancelled",
      NEW_MESSAGE: "newMessage",
      SCHEDULE_UPDATED: "scheduleUpdated",
      SYSTEM: "system",
    }

    const prefKey = typeToPref[type]
    if (prefKey && prefs[prefKey] === false) {
      return null
    }

    const notification = await this.prisma.orm.public.Notification.create({
      userId,
      type,
      title,
      body,
      ...(url ? { url } : {}),
    })

    if (prefs.pushEnabled) {
      this.socket.emitToUser(userId, "notification", notification)

      // Fire-and-forget browser push (non-blocking)
      this.push
        .sendToUser(userId, { title, body, ...(url ? { url } : {}) })
        .catch((err) => {
          this.logger.warn(
            `Push notification failed for user ${userId}: ${err instanceof Error ? err.message : String(err)}`,
          )
        })
    }

    return notification
  }
}
