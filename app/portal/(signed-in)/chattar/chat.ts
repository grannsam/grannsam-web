/**
 * Shared chat vocabulary, kept in one place because the app and the portal must agree on it.
 *
 * `message_deleted` is a sentinel the app writes into `messages.message` (and into
 * `chats.last_message`) when someone deletes a message — see `chatMessagePreview.ts` in the app
 * repo. It is a code, not a sentence, so rendering it raw would show an admin the literal string
 * "message_deleted".
 */
export const DELETED_SENTINEL = "message_deleted";

export const CONTEXT_LABEL: Record<string, string> = {
  engagement: "Aktivitet",
  support: "Ärende",
  admin_group: "Styrelsen",
  admin_direct: "Medlem ↔ styrelsen",
  board_member: "Styrelsemedlem",
};

export function contextLabel(contextType: string | null | undefined): string {
  return CONTEXT_LABEL[contextType ?? ""] ?? "Chatt";
}

/**
 * Unread, the way the app's `countsAsUnread` has it: there is a newer message than the last time I
 * read the chat, and it is not one of mine. Without the sender check, your own reply would mark the
 * thread unread for yourself.
 */
export function isUnread(chat: {
  last_message_at: string | null;
  last_message_sender_id: string | null;
}, lastReadAt: string | null, myId: string): boolean {
  if (!chat.last_message_at) return false;
  if (chat.last_message_sender_id === myId) return false;
  if (!lastReadAt) return true;
  return new Date(chat.last_message_at).getTime() > new Date(lastReadAt).getTime();
}
