import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common"
import { and, or } from "@telehealth/db"
import { sanitize } from "../common/utils/sanitize"
import { SocketService } from "../notifications/socket.service"
import { PrismaService } from "../prisma/prisma.service"

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly socket: SocketService,
  ) {}

  /**
   * Assert that the current user can chat with the other user.
   *
   * Authorization policy:
   * - Users can chat if they have ANY shared appointment (any status).
   * - This allows continued communication even after an appointment is
   *   cancelled or completed (e.g., follow-up questions, prescription
   *   clarifications, or post-visit care coordination).
   * - If `appointmentId` is provided, the check is scoped to that specific
   *   appointment. If omitted, any shared appointment suffices.
   * - The chat is strictly between a patient and a doctor (no admin chat).
   *
   * To restrict to active appointments only, add:
   *   status: { in: ['BOOKED', 'CONFIRMED', 'IN_PROGRESS'] }
   */
  private async assertCanChat(
    userId: string,
    otherUserId: string,
    appointmentId?: string,
  ) {
    const appointment = await this.prisma.orm.public.Appointment.with(
      (appointments) =>
        appointmentId ? appointments.where({ id: appointmentId }) : undefined,
    )
      .where((appointment) =>
        or(
          and(
            appointment.patientId.eq(userId),
            appointment.doctor.some((doctor) => doctor.userId.eq(otherUserId)),
          ),
          and(
            appointment.patientId.eq(otherUserId),
            appointment.doctor.some((doctor) => doctor.userId.eq(userId)),
          ),
        ),
      )
      .select("id")
      .first()

    if (!appointment) {
      throw new ForbiddenException(
        "Chat is only available between appointment participants",
      )
    }
  }

  /**
   * Send a message from one user to another.
   */
  async sendMessage(
    senderId: string,
    receiverId: string,
    content: string,
    appointmentId?: string,
  ) {
    // Verify receiver exists
    const receiver = await this.prisma.orm.public.User.where({
      id: receiverId,
    }).first()
    if (!receiver) {
      throw new NotFoundException("Receiver not found")
    }

    if (senderId === receiverId) {
      throw new BadRequestException("Cannot send messages to yourself")
    }

    await this.assertCanChat(senderId, receiverId, appointmentId)

    const safeContent = sanitize(content, 5000) ?? ""

    const message = await this.prisma.orm.public.ChatMessage.include(
      "sender",
      (sender) => sender.select("id", "name", "email", "image"),
    )
      .include("receiver", (receiver) => receiver.select("id", "name", "email"))
      .create({
        senderId,
        receiverId,
        content: safeContent,
        appointmentId: appointmentId || null,
      })

    // Real-time delivery: emit to the receiver via Socket.io
    try {
      this.socket.emitToUser(receiverId, "chat:message", message)
      // Also emit to the sender so their other sessions get the message
      this.socket.emitToUser(senderId, "chat:message", message)
    } catch (err) {
      this.logger.error(
        `Failed to emit chat message via socket: ${err instanceof Error ? err.message : String(err)}`,
      )
    }

    return message
  }

  /**
   * Get conversation between two users.
   */
  async getConversation(userId: string, otherUserId: string, limit = 50) {
    await this.assertCanChat(userId, otherUserId)

    const messages = await this.prisma.orm.public.ChatMessage.where((message) =>
      or(
        and(message.senderId.eq(userId), message.receiverId.eq(otherUserId)),
        and(message.senderId.eq(otherUserId), message.receiverId.eq(userId)),
      ),
    )
      .include("sender", (sender) =>
        sender.select("id", "name", "email", "image"),
      )
      .orderBy((message) => message.createdAt.desc())
      .limit(limit)
      .all()
    return [...messages].reverse()
  }

  /**
   * Get all conversations for a user (list of people they've chatted with).
   */
  async getConversations(userId: string) {
    // Get distinct users the current user has chatted with
    const sentMessages = await this.prisma.orm.public.ChatMessage.where({
      senderId: userId,
    })
      .select("receiverId")
      .distinct("receiverId")
      .all()

    const receivedMessages = await this.prisma.orm.public.ChatMessage.where({
      receiverId: userId,
    })
      .select("senderId")
      .distinct("senderId")
      .all()

    const otherUserIds = [
      ...new Set([
        ...sentMessages.map((m) => m.receiverId),
        ...receivedMessages.map((m) => m.senderId),
      ]),
    ]

    if (otherUserIds.length === 0) return []

    // Batch fetch: last message per conversation partner, unread counts, and user profiles
    const [allLastMessages, allUnreadCounts, allUsers] = await Promise.all([
      // Use raw query to get only the latest message per conversation partner
      // instead of fetching all messages and discarding all but one
      this.prisma.query(
        this.prisma.raw.sql`
        SELECT DISTINCT ON (partner_id)
          m.id, m.content, m."senderId", m."receiverId", m."createdAt",
          u.name AS "senderName", u.email AS "senderEmail", u.image AS "senderImage"
        FROM "chat_messages" m
        JOIN "User" u ON u.id = m."senderId"
        CROSS JOIN LATERAL (
          SELECT CASE WHEN m."senderId" = ${userId} THEN m."receiverId" ELSE m."senderId" END AS partner_id
        ) p
        WHERE m."senderId" = ${userId} OR m."receiverId" = ${userId}
        ORDER BY partner_id, m."createdAt" DESC
      `
          .returnsRow({
            id: "pg/text@1",
            content: "pg/text@1",
            senderId: "pg/text@1",
            receiverId: "pg/text@1",
            createdAt: "pg/timestamp-date@1",
            senderName: { codecId: "pg/text@1", nullable: true },
            senderEmail: "pg/text@1",
            senderImage: { codecId: "pg/text@1", nullable: true },
          })
          .build(),
      ),
      this.prisma.orm.public.ChatMessage.where((message) =>
        and(
          message.receiverId.eq(userId),
          message.isRead.eq(false),
          message.senderId.in(otherUserIds),
        ),
      )
        .groupBy("senderId")
        .aggregate((a) => ({ count: a.count() })),
      this.prisma.orm.public.User.where((user) => user.id.in(otherUserIds))
        .select("id", "name", "email", "image")
        .all(),
    ])

    // Index batch results by conversation partner
    const lastMessageByUser = new Map(
      allLastMessages.map((msg) => [
        msg.receiverId === userId ? msg.senderId : msg.receiverId,
        {
          id: msg.id,
          content: msg.content,
          senderId: msg.senderId,
          receiverId: msg.receiverId,
          createdAt: msg.createdAt,
          sender: {
            id: msg.senderId,
            name: msg.senderName,
            email: msg.senderEmail,
            image: msg.senderImage,
          },
        },
      ]),
    )
    const unreadByUser = new Map(
      allUnreadCounts.map((g) => [g.senderId, g.count]),
    )
    const userById = new Map(allUsers.map((u) => [u.id, u]))

    const conversations = otherUserIds.map((otherUserId) => ({
      otherUser: userById.get(otherUserId) || null,
      lastMessage: lastMessageByUser.get(otherUserId) || null,
      unreadCount: unreadByUser.get(otherUserId) || 0,
    }))

    // Sort by last message time
    return conversations.sort((a, b) => {
      const aTime = a.lastMessage?.createdAt?.getTime() || 0
      const bTime = b.lastMessage?.createdAt?.getTime() || 0
      return bTime - aTime
    })
  }

  /**
   * Mark messages as read.
   */
  async markAsRead(userId: string, senderId: string) {
    await this.assertCanChat(userId, senderId)

    const count = await this.prisma.orm.public.ChatMessage.where({
      senderId,
      receiverId: userId,
      isRead: false,
    }).updateAndCount({ isRead: true })
    return { count }
  }

  /**
   * Get unread count for a user.
   */
  async getUnreadCount(userId: string) {
    const result = await this.prisma.orm.public.ChatMessage.where({
      receiverId: userId,
      isRead: false,
    }).aggregate((a) => ({ count: a.count() }))
    return { count: result.count }
  }

  /**
   * Get potential contacts based on appointments.
   * For patients: returns doctors they've had appointments with.
   * For doctors: returns patients they've had appointments with.
   */
  async getContacts(userId: string) {
    const user = await this.prisma.orm.public.User.where({ id: userId })
      .select("role")
      .first()

    if (!user) return []

    if (user.role === "PATIENT") {
      // Get doctors from appointments
      const appointments = await this.prisma.orm.public.Appointment.where({
        patientId: userId,
      })
        .include("doctor", (doctor) =>
          doctor
            .select("userId")
            .include("user", (user) =>
              user.select("id", "name", "email", "image"),
            ),
        )
        .distinct("doctorId")
        .all()

      return appointments.flatMap((appt) =>
        appt.doctor?.user ? [appt.doctor.user] : [],
      )
    } else {
      // Get patients from appointments
      const appointments = await this.prisma.orm.public.Appointment.where(
        (appointment) =>
          appointment.doctor.some((doctor) => doctor.userId.eq(userId)),
      )
        .include("patient", (patient) =>
          patient.select("id", "name", "email", "image"),
        )
        .distinct("patientId")
        .all()

      return appointments.flatMap((appt) =>
        appt.patient ? [appt.patient] : [],
      )
    }
  }
}
