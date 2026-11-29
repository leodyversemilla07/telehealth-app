import type { AuthedTrpcContext } from "../trpc/context.types"
import { ChatRouter } from "./chat.router"
import { ChatService } from "./chat.service"

describe("ChatRouter", () => {
  let router: ChatRouter
  let service: {
    sendMessage: jest.Mock
    getConversation: jest.Mock
    getConversations: jest.Mock
    markAsRead: jest.Mock
    getUnreadCount: jest.Mock
    getContacts: jest.Mock
  }

  const ctx = {
    user: { id: "user-1", role: "PATIENT" },
  } as unknown as AuthedTrpcContext

  beforeEach(() => {
    service = {
      sendMessage: jest.fn().mockResolvedValue({ id: "msg-1" }),
      getConversation: jest.fn().mockResolvedValue([]),
      getConversations: jest.fn().mockResolvedValue([]),
      markAsRead: jest.fn().mockResolvedValue({ count: 1 }),
      getUnreadCount: jest.fn().mockResolvedValue(3),
      getContacts: jest.fn().mockResolvedValue([]),
    }
    router = new ChatRouter(service as unknown as ChatService)
  })

  it("conversations delegates with the user id", async () => {
    await router.conversations(ctx)
    expect(service.getConversations).toHaveBeenCalledWith("user-1")
  })

  it("conversation delegates with the partner and the limit", async () => {
    await router.conversation(ctx, { otherUserId: "user-2", limit: 10 })
    expect(service.getConversation).toHaveBeenCalledWith("user-1", "user-2", 10)
  })

  it("conversation caps the limit at 200", async () => {
    await router.conversation(ctx, { otherUserId: "user-2", limit: 5000 })
    expect(service.getConversation).toHaveBeenCalledWith(
      "user-1",
      "user-2",
      200,
    )
  })

  it("contacts delegates with the user id", async () => {
    await router.contacts(ctx)
    expect(service.getContacts).toHaveBeenCalledWith("user-1")
  })

  it("unreadCount delegates with the user id", async () => {
    await expect(router.unreadCount(ctx)).resolves.toBe(3)
    expect(service.getUnreadCount).toHaveBeenCalledWith("user-1")
  })

  it("send forwards the message", async () => {
    await router.send(ctx, {
      receiverId: "user-2",
      content: "hello",
      appointmentId: "apt-1",
    })
    expect(service.sendMessage).toHaveBeenCalledWith(
      "user-1",
      "user-2",
      "hello",
      "apt-1",
    )
  })

  it("markAsRead delegates with the sender id", async () => {
    await router.markAsRead(ctx, { senderId: "user-2" })
    expect(service.markAsRead).toHaveBeenCalledWith("user-1", "user-2")
  })
})
