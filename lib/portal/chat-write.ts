/**
 * Writing a chat message, in one place.
 *
 * Pulled out of `chattar/actions.ts` when the ärende lifecycle needed the same two writes. A third
 * copy was the alternative, and the second write is exactly the kind of thing a copy forgets.
 *
 * THE SECOND WRITE IS NOT OPTIONAL and no trigger does it: the inbox in both surfaces sorts and
 * previews from `chats.last_message*`, so a message written without them arrives in the thread and
 * yet leaves the chat list showing the previous message at its old position. It is also non-fatal,
 * exactly as in the app's `chatService.sendMessage` — the message is already sent, and failing the
 * caller would invite them to send it again.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** `messages.message` has no length limit in the schema; this is the portal's own guard. */
export const CHAT_MESSAGE_MAX = 4000;

export type ChatMessage = {
  chatId: string;
  senderId: string;
  message: string;
  /**
   * An automated line the portal writes on the admin's behalf is still THEIR message, not a system
   * message: the app's report lifecycle sends these as `text` from the admin, and
   * `notify_member_thread_message` skips system messages entirely. Left as a parameter so that
   * choice is visible rather than implied.
   */
  isSystemMessage?: boolean;
};

/**
 * Inserts the message and refreshes the chat's preview columns.
 *
 * Returns the insert's error, if any. A failure to update the preview is logged and swallowed —
 * see the header.
 */
export async function insertChatMessage(
  supabase: SupabaseClient,
  { chatId, senderId, message, isSystemMessage = false }: ChatMessage,
): Promise<{ error: unknown | null }> {
  const { error } = await supabase.from("messages").insert({
    chat_id: chatId,
    sender_id: senderId,
    message,
    message_type: "text",
    metadata: {},
    is_system_message: isSystemMessage,
  });
  if (error) return { error };

  const now = new Date().toISOString();
  const { error: previewError } = await supabase
    .from("chats")
    .update({
      last_message: message,
      last_message_at: now,
      last_message_sender_id: senderId,
      updated_at: now,
    })
    .eq("id", chatId);
  if (previewError) {
    console.error("[portal] message sent but chat preview not updated:", previewError);
  }

  return { error: null };
}
