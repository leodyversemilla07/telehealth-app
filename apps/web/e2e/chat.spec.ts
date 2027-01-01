import {
  type Browser,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test"
import { expectPageAccessible } from "./a11y"
import { loginAs, trpcGet, trpcPost } from "./helpers"

/**
 * Direct-message coverage (SRS F-CHAT-01/02/03).
 *
 * - F-CHAT-01: a patient and doctor each keep their conversation open in
 *   separate browser contexts; every message appears on both sides without a
 *   reload (Socket.IO invalidation, below the 30s polling fallback).
 * - F-CHAT-02: history survives reloads and the unread badge appears on the
 *   recipient's conversation list, then clears when the conversation is opened.
 * - F-CHAT-03: markup is stripped by DOMPurify before storage and never
 *   executes or renders as DOM in the conversation.
 *
 * Each run uses unique message markers so accumulated local history cannot
 * satisfy an assertion. Unread state is cleared before and after the run, and
 * no seeded appointment is touched (chat authorization only needs the seeded
 * Alice -> Dr. Santos appointment to already exist).
 */

const BASE_URL = process.env.WEB_URL || "http://localhost:3000"
const ALICE_NAME = /Alice Johnson/
const DOCTOR_NAME = /Dr\. Maria Santos/

type UserSummary = {
  id: string
  name: string | null
  email: string
}

type ChatMessage = {
  id: string
  senderId: string
  receiverId: string
  content: string
}

type Conversation = {
  otherUser: UserSummary | null
  lastMessage: ChatMessage | null
  unreadCount: number
}

async function newSession(browser: Browser) {
  const context = await browser.newContext({ baseURL: BASE_URL })
  const page = await context.newPage()
  return { context, page }
}

async function openChat(page: Page, role: "patient" | "doctor") {
  const socketHandshake = page
    .waitForResponse(
      (response) =>
        response.url().includes("/socket.io/") && response.status() === 200,
      { timeout: 15_000 },
    )
    .catch(() => null)
  await page.goto(role === "patient" ? "/patient/chat" : "/doctor/chat")
  await expect(
    page.getByRole("main").getByText("Messages", { exact: true }).first(),
  ).toBeVisible({ timeout: 15_000 })
  await socketHandshake
  // The namespace connection packet follows the Engine.IO handshake; give
  // the server a beat to authenticate the session and join the user room.
  await page.waitForTimeout(250)
}

async function openConversationFromContacts(page: Page, contactName: RegExp) {
  await page.getByRole("button", { name: /new chat/i }).click()
  const contact = page.getByRole("button", { name: contactName }).first()
  await expect(contact).toBeVisible({ timeout: 15_000 })
  await contact.click()

  const composer = page.getByLabel("Message", { exact: true })
  await expect(composer).toBeVisible({ timeout: 15_000 })
  return composer
}

/** Wait until the selected conversation has loaded messages and the current user. */
async function waitForConversationPane(page: Page) {
  const empty = page.getByText(/No messages yet\. Start the conversation!/i)
  const bubble = page.locator("p.leading-relaxed")
  await expect(empty.or(bubble.first()).first()).toBeVisible({
    timeout: 15_000,
  })
}

function messageBubble(page: Page, content: string): Locator {
  return page.locator("p.leading-relaxed").filter({ hasText: content })
}

async function conversationWith(page: Page, userId: string) {
  const conversations = await trpcGet<Conversation[]>(
    page.request,
    "chat.conversations",
  )
  return conversations.find((entry) => entry.otherUser?.id === userId)
}

async function clearUnreadAs(
  browser: Browser,
  role: "patient" | "doctor",
  otherName: RegExp,
) {
  const { context, page } = await newSession(browser)
  try {
    await loginAs(page, role)
    const contacts = await trpcGet<UserSummary[]>(page.request, "chat.contacts")
    const other = contacts.find((contact) => otherName.test(contact.name ?? ""))
    if (other) {
      await trpcPost(page.request, "chat.markAsRead", { senderId: other.id })
    }
  } catch {
    // Cleanup failures must not mask the test result.
  } finally {
    await context.close()
  }
}

test.describe("Chat real-time, persistence, and sanitization", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 })

  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

  test.afterAll(async ({ browser }) => {
    await clearUnreadAs(browser, "doctor", ALICE_NAME)
    await clearUnreadAs(browser, "patient", DOCTOR_NAME)
  })

  test("1 - messages are delivered in real time in both directions", async ({
    browser,
  }) => {
    const patientSession = await newSession(browser)
    const doctorSession = await newSession(browser)
    try {
      const { page: patientPage } = patientSession
      const { page: doctorPage } = doctorSession

      await loginAs(patientPage, "patient")
      await loginAs(doctorPage, "doctor")

      await Promise.all([
        openChat(patientPage, "patient"),
        openChat(doctorPage, "doctor"),
      ])

      const [patientComposer] = await Promise.all([
        openConversationFromContacts(patientPage, DOCTOR_NAME),
        openConversationFromContacts(doctorPage, ALICE_NAME),
      ])
      await Promise.all([
        waitForConversationPane(patientPage),
        waitForConversationPane(doctorPage),
      ])

      const patientMessage = `Patient realtime ${runId}`
      await patientComposer.fill(patientMessage)
      await patientComposer.press("Enter")

      await expect(messageBubble(patientPage, patientMessage)).toBeVisible({
        timeout: 10_000,
      })
      // Doctor page was already open and did not reload; 10s is below the
      // 30s polling fallback, so this requires the socket event.
      await expect(messageBubble(doctorPage, patientMessage)).toBeVisible({
        timeout: 10_000,
      })

      const doctorMessage = `Doctor realtime ${runId}`
      const doctorComposer = doctorPage.getByLabel("Message", { exact: true })
      await doctorComposer.fill(doctorMessage)
      await doctorComposer.press("Enter")

      await expect(messageBubble(doctorPage, doctorMessage)).toBeVisible({
        timeout: 10_000,
      })
      await expect(messageBubble(patientPage, doctorMessage)).toBeVisible({
        timeout: 10_000,
      })

      await expectPageAccessible(
        patientPage,
        "patient chat with real-time messages",
      )
      await expectPageAccessible(
        doctorPage,
        "doctor chat with real-time messages",
      )
    } finally {
      await patientSession.context.close()
      await doctorSession.context.close()
    }
  })

  test("2 - messages persist and unread state clears when opened", async ({
    browser,
  }) => {
    const patientSession = await newSession(browser)
    const doctorSession = await newSession(browser)
    try {
      const { page: patientPage } = patientSession
      const { page: doctorPage } = doctorSession

      await loginAs(patientPage, "patient")
      await loginAs(doctorPage, "doctor")

      const me = await trpcGet<{ user: { id: string } }>(
        patientPage.request,
        "users.me",
      )
      const patientId = me.user.id
      expect(patientId).toBeTruthy()

      // Remove unread messages left by earlier local runs so the badge count
      // asserted below belongs to this run's message alone.
      await trpcPost(doctorPage.request, "chat.markAsRead", {
        senderId: patientId,
      })

      await openChat(doctorPage, "doctor")
      await openChat(patientPage, "patient")
      const patientComposer = await openConversationFromContacts(
        patientPage,
        DOCTOR_NAME,
      )
      await waitForConversationPane(patientPage)

      const message = `Persisted unread ${runId}`
      await patientComposer.fill(message)
      await patientComposer.press("Enter")
      await expect(messageBubble(patientPage, message)).toBeVisible({
        timeout: 10_000,
      })

      const conversationItem = doctorPage.getByRole("button", {
        name: ALICE_NAME,
      })
      await expect(conversationItem).toBeVisible({ timeout: 10_000 })
      await expect(conversationItem).toContainText(message)
      await expect(
        conversationItem.getByText("1", { exact: true }),
      ).toBeVisible({
        timeout: 10_000,
      })

      await expect
        .poll(async () => {
          const conversation = await conversationWith(doctorPage, patientId)
          return {
            unread: conversation?.unreadCount,
            last: conversation?.lastMessage?.content,
          }
        })
        .toEqual({ unread: 1, last: message })

      // Opening the conversation marks it read and clears the badge.
      await conversationItem.click()
      await expect(messageBubble(doctorPage, message)).toBeVisible({
        timeout: 10_000,
      })
      await expect(
        conversationItem.getByText("1", { exact: true }),
      ).toHaveCount(0, { timeout: 10_000 })
      await expect
        .poll(async () => {
          const conversation = await conversationWith(doctorPage, patientId)
          return conversation?.unreadCount
        })
        .toBe(0)

      await expectPageAccessible(
        doctorPage,
        "doctor chat with persisted message",
      )

      // Reload the doctor: read state and the message both persist.
      await doctorPage.reload()
      await expect(
        doctorPage
          .getByRole("main")
          .getByText("Messages", { exact: true })
          .first(),
      ).toBeVisible({ timeout: 15_000 })
      const reloadedConversation = doctorPage.getByRole("button", {
        name: ALICE_NAME,
      })
      await expect(reloadedConversation).toBeVisible({ timeout: 15_000 })
      await expect(
        reloadedConversation.getByText("1", { exact: true }),
      ).toHaveCount(0)
      await reloadedConversation.click()
      await expect(messageBubble(doctorPage, message)).toBeVisible({
        timeout: 10_000,
      })

      // The patient also still sees the sent message after a fresh reload.
      await patientPage.reload()
      await expect(
        patientPage
          .getByRole("main")
          .getByText("Messages", { exact: true })
          .first(),
      ).toBeVisible({ timeout: 15_000 })
      await openConversationFromContacts(patientPage, DOCTOR_NAME)
      await waitForConversationPane(patientPage)
      await expect(messageBubble(patientPage, message)).toBeVisible({
        timeout: 10_000,
      })
    } finally {
      await patientSession.context.close()
      await doctorSession.context.close()
    }
  })

  test("3 - markup in messages is sanitized before storage", async ({
    browser,
  }) => {
    const session = await newSession(browser)
    try {
      const { page } = session
      await loginAs(page, "patient")

      const contacts = await trpcGet<UserSummary[]>(
        page.request,
        "chat.contacts",
      )
      const doctor = contacts.find((contact) =>
        DOCTOR_NAME.test(contact.name ?? ""),
      )
      if (!doctor) throw new Error("the seed doctor is not a chat contact")

      await openChat(page, "patient")
      const composer = await openConversationFromContacts(page, DOCTOR_NAME)
      await waitForConversationPane(page)

      const marker = `Sanitized ${runId}`
      const payload = `${marker} <script>window.__chatXss = true</script><img src=x onerror="window.__chatXss = true"><b>safe</b>`
      const expectedContent = `${marker} safe`

      await page.evaluate(() => {
        ;(window as unknown as { __chatXss?: boolean }).__chatXss = false
      })
      await composer.fill(payload)
      await composer.press("Enter")

      const bubble = messageBubble(page, expectedContent)
      await expect(bubble).toBeVisible({ timeout: 10_000 })
      await expect(bubble.locator("script, img, b")).toHaveCount(0)
      await expect(page.getByText("window.__chatXss = true")).toHaveCount(0)
      expect(
        await page.evaluate(
          () => (window as unknown as { __chatXss?: boolean }).__chatXss,
        ),
      ).toBe(false)

      const messages = await trpcGet<ChatMessage[]>(
        page.request,
        "chat.conversation",
        { otherUserId: doctor.id, limit: 50 },
      )
      const storedFromRun = messages.filter((entry) =>
        entry.content.includes(marker),
      )
      expect(storedFromRun).toHaveLength(1)
      expect(storedFromRun[0]?.content).toBe(expectedContent)

      // The sanitized text is what reloads from storage too.
      await page.reload()
      await expect(
        page.getByRole("main").getByText("Messages", { exact: true }).first(),
      ).toBeVisible({ timeout: 15_000 })
      await openConversationFromContacts(page, DOCTOR_NAME)
      await expect(messageBubble(page, expectedContent)).toBeVisible({
        timeout: 10_000,
      })
      await expectPageAccessible(page, "patient chat with sanitized message")
    } finally {
      await session.context.close()
    }
  })
})
