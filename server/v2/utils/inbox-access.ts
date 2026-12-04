/**
 * WHO CAN OPEN THE INBOX. The Inbox routes are mounted `...auth, noHomeworker` and the referral-agent gate only lets a
 * referral agent reach the Affiliate Hub, so a user holding either role cannot open it. Roles are the caller's FULL role
 * union (a homeworker who is also an agent is still a homeworker).
 *
 * Everything that sends someone to the Inbox, or hides something because the Inbox now shows it, asks this one rule:
 * notification links, assignment, and Live Chat's portal chats. (The org-wide, id-based form of the same rule is
 * `inboxBlockedUserIds` in the portal-inbox service; it reads these same two roles.)
 */
export const INBOX_BLOCKED_ROLES: readonly string[] = ["homeworker", "referral_agent"];

export function canOpenInbox(roles: readonly string[]): boolean {
  return !roles.some((role) => INBOX_BLOCKED_ROLES.includes(role));
}

/**
 * THE Live Chat exception (product owner, 4 Dec 2026; not yet confirmed): customer portal chats are answered in the
 * Inbox only, so Live Chat hides them from everyone who can open the Inbox. Users who CANNOT open the Inbox
 * (homeworkers, referral agents) keep seeing the portal chats they are a participant of on Live Chat, as before.
 *
 * To remove the exception later, make this return false: nobody then sees portal chats on Live Chat.
 */
export function liveChatShowsPortalChats(roles: readonly string[]): boolean {
  return !canOpenInbox(roles);
}
