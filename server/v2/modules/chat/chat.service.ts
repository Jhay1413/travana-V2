import { chatRepository } from "./chat.repository";
import { notificationService } from "../notification/notification.service";
import { AppError } from "../../utils/error-handler";
import { sanitizeRichText } from "../../utils/sanitize-rich-text";
import { chatConversationLink } from "../../utils/chat-link";
import type { InsertChatMessage } from "@shared/schema";
import { bridgeAgentReplyToPortal, isPortalSender } from "../../../services/portal-chat-bridge";
import { portalInboxService } from "../portal-inbox/portal-inbox.service";
import { liveChatShowsPortalChats } from "../../utils/inbox-access";
import { portalConversationId } from "../../utils/portal-conversation-id";
import { PORTAL_CHAT_MOVED_CODE, type ChatViewer } from "./chat.types";

const NOT_A_PARTICIPANT = "You are not a participant of this conversation";

// Rows written before write-side sanitising existed may hold unsafe HTML, so
// content is also cleaned on the way out. sanitizeRichText is idempotent.
function cleanLastMessage<T extends { content: string }>(m: T | undefined): T | null {
  return m ? { ...m, content: sanitizeRichText(m.content ?? "") } : null;
}

// A staff reply in a customer's portal chat: the v1 bridge writes the customer's portal message and push, then the
// Inbox's copy of that conversation is marked answered and refreshed. Fire-and-forget (the staff member's send must
// not wait on it); failures are logged, never thrown.
async function relayReplyToPortal(conversationId: string, senderId: string, senderName: string, content: string): Promise<void> {
  try {
    const written = await bridgeAgentReplyToPortal(conversationId, senderId, senderName, content);
    // Only a reply the customer really received marks the Inbox conversation answered; a staff-to-staff chat or a
    // failed bridge never reaches the Inbox service (no lookup at all).
    if (written === true) await portalInboxService.recordLiveChatReply(conversationId);
  } catch (err) {
    console.error("[chat] portal reply relay failed:", err);
  }
}

// Customer portal chats are answered in the Inbox. For a caller who can open the Inbox, a by-id Live Chat call on one is
// not served: 409 carrying the Inbox target, so the client can redirect. It runs only AFTER the participant check has
// passed (a non-participant still gets today's 403, and learns nothing), and the portal client must belong to the
// caller's own agency. Callers for whom Live Chat still shows portal chats (see liveChatShowsPortalChats) pass through.
async function assertNotMovedToInbox(conversationId: string, viewer: ChatViewer): Promise<void> {
  if (liveChatShowsPortalChats(viewer.roles)) return;
  const link = await chatRepository.findPortalLink(conversationId);
  if (!link) return;
  if (!viewer.orgId || link.orgId !== viewer.orgId) throw new AppError(NOT_A_PARTICIPANT, 403);
  throw new AppError("This customer chat is answered in the Inbox", 409, true, PORTAL_CHAT_MOVED_CODE, {
    inboxConversationId: portalConversationId(link.portalClientId),
  });
}

export const chatService = {
  async getConversations(viewer: ChatViewer) {
    const all = await chatRepository.findConversationsByUserId(viewer.userId);
    // Portal chats are in the Inbox for everyone who can open it: not listed, so neither are their unread counts.
    const conversations = liveChatShowsPortalChats(viewer.roles) ? all : all.filter((c) => !c.portalClientId);
    const userId = viewer.userId;
    const convIds = conversations.map(c => c.id);
    const [unreadCounts, lastMessages, allParticipants] = await Promise.all([
      chatRepository.getUnreadCounts(userId),
      chatRepository.getLastMessages(convIds),
      Promise.all(convIds.map(id => chatRepository.findParticipantsByConversation(id))),
    ]);
    const unreadMap = new Map(unreadCounts.map(u => [u.conversation_id, u.unread_count]));
    const lastMsgMap = new Map(lastMessages.map(m => [m.conversation_id, m]));
    return conversations.map((conv, i) => ({
      ...conv,
      participants: allParticipants[i] || [],
      unreadCount: unreadMap.get(conv.id) || 0,
      lastMessage: cleanLastMessage(lastMsgMap.get(conv.id)),
    }));
  },

  async getOrCreateDirectConversation(userId1: string, userId2: string) {
    const existing = await chatRepository.findDirectConversation(userId1, userId2);
    if (existing) return existing;
    const conv = await chatRepository.createConversation({ type: "direct", createdBy: userId1 });
    await chatRepository.addParticipant({ conversationId: conv.id, userId: userId1 });
    await chatRepository.addParticipant({ conversationId: conv.id, userId: userId2 });
    return conv.id;
  },

  async createGroupConversation(name: string, createdBy: string, participantIds: string[]) {
    const conv = await chatRepository.createConversation({ type: "group", name, createdBy });
    for (const uid of participantIds) {
      await chatRepository.addParticipant({ conversationId: conv.id, userId: uid });
    }
    return conv;
  },

  async verifyMembership(conversationId: string, userId: string) {
    const isMember = await chatRepository.isParticipant(conversationId, userId);
    if (!isMember) throw new AppError(NOT_A_PARTICIPANT, 403);
  },

  async getMessages(conversationId: string, viewer: ChatViewer) {
    const userId = viewer.userId;
    await chatService.verifyMembership(conversationId, userId);
    await assertNotMovedToInbox(conversationId, viewer);
    await chatRepository.updateLastRead(conversationId, userId);
    const messages = await chatRepository.findMessagesByConversation(conversationId);
    return messages
      .map(m => (typeof m.content === "string" ? { ...m, content: sanitizeRichText(m.content) } : m))
      .reverse();
  },

  async sendMessage(conversationId: string, viewer: ChatViewer, content: string, fileData?: { fileUrl: string; fileName: string; fileType: string; fileSize: number }) {
    const senderId = viewer.userId;
    // content is rendered as HTML by the client, so strip anything scriptable.
    const safeContent = sanitizeRichText(content.trim()).trim();
    if (!safeContent && !fileData) throw new AppError("Message cannot be empty", 400);
    await chatService.verifyMembership(conversationId, senderId);
    // A customer portal chat is answered in the Inbox: nothing is written from Live Chat for an Inbox user.
    await assertNotMovedToInbox(conversationId, viewer);
    const messageData: InsertChatMessage = { conversationId, senderId, content: safeContent };
    if (fileData) {
      messageData.fileUrl = fileData.fileUrl;
      messageData.fileName = fileData.fileName;
      messageData.fileType = fileData.fileType;
      messageData.fileSize = fileData.fileSize;
    }
    const message = await chatRepository.createMessage(messageData);

    try {
      const participants = await chatRepository.findParticipantsByConversation(conversationId);
      const senderName = participants.find(pp => pp.userId === senderId)?.userName || "Someone";
      const plainText = content.replace(/<[^>]*>/g, "").trim();
      const preview = plainText.length > 80 ? plainText.slice(0, 80) + "…" : plainText;
      let notifBody: string;
      if (fileData && preview) {
        notifBody = `${preview} [file: ${fileData.fileName}]`;
      } else if (fileData) {
        notifBody = `Sent a file: ${fileData.fileName}`;
      } else if (preview) {
        notifBody = preview;
      } else {
        notifBody = "Sent a message";
      }
      const recipientIds = participants.map((p) => p.userId).filter((id): id is string => !!id && id !== senderId);
      // A portal chat's notification leads Inbox users to the Inbox conversation (same helper as the bridge's), others
      // (homeworkers, referral agents) to Live Chat; staff-to-staff chats always link to Live Chat.
      // Never lets a failed lookup skip the rest (the customer relay below still has to run).
      const portalLink = await chatRepository.findPortalLink(conversationId).catch(() => undefined);
      const portalLinks = portalLink
        ? await portalInboxService.notificationLinks(portalLink.orgId, portalLink.portalClientId, conversationId, recipientIds)
        : null;
      for (const p of participants) {
        if (p.userId !== senderId && p.userId) {
          try {
            await notificationService.create({
              userId: p.userId,
              type: "chat_message",
              title: "New Chat Message",
              message: `${senderName}: ${notifBody}`,
              link: portalLinks?.get(p.userId) ?? chatConversationLink(conversationId),
              read: false,
            });
          } catch {}
        }
      }
      if (!isPortalSender(senderId)) {
        const senderUser = participants.find(pp => pp.userId === senderId);
        void relayReplyToPortal(conversationId, senderId, senderUser?.userName || "Agent", content);
      }
    } catch {}

    return message;
  },

  async markRead(conversationId: string, viewer: ChatViewer) {
    await chatService.verifyMembership(conversationId, viewer.userId);
    await assertNotMovedToInbox(conversationId, viewer);
    await chatRepository.updateLastRead(conversationId, viewer.userId);
  },
};
