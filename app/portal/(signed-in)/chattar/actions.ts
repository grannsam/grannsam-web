"use server";

/**
 * Chat mutations: send a message, and mark a chat read.
 *
 * `sendMessage` mirrors the app's chatService.sendMessage exactly, including the second write that
 * updates `chats.last_message*`. THAT SECOND WRITE IS NOT OPTIONAL and no trigger does it: the
 * inbox in both surfaces sorts and previews from those columns, so a message sent from the portal
 * without them would arrive in the thread and yet leave the chat list showing the previous message
 * at its old position. It is also non-fatal, exactly as in the app — the message is already sent,
 * and failing the whole action would tell the admin to send it again.
 *
 * What the portal deliberately does NOT do: send images or files. `messages_insert` allows
 * `message_type in ('text','image','file')`, but an image needs an upload to the private
 * `chat-images` bucket plus `metadata.image_path`, and half an implementation that writes a row the
 * app cannot render is worse than not offering it.
 */
import { revalidatePath } from "next/cache";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { failWith, succeed } from "@/lib/portal/feedback";
import { markChatRead } from "@/lib/portal/chat-read";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LENGTH = 4000;

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function sendChatMessage(form: FormData) {
  const user = await requirePortalUser();
  const chatId = text(form, "chatId");
  const message = text(form, "message");
  const detailPath = `/chattar/${chatId}`;

  if (!UUID.test(chatId)) return failWith("/chattar", "saknas");
  if (!message) return failWith(detailPath, "tomt-meddelande");
  if (message.length > MAX_LENGTH) return failWith(detailPath, "ogiltig");

  const supabase = await portalSupabase();

  const { error } = await supabase.from("messages").insert({
    chat_id: chatId,
    sender_id: user.id,
    message,
    message_type: "text",
    metadata: {},
    is_system_message: false,
  });

  if (error) {
    // messages_insert requires a chat_participants row for this user, so a non-participant lands
    // here rather than being told the chat exists.
    const code = (error as { code?: string }).code;
    return failWith(detailPath, code === "42501" ? "ej-behorig" : "fel", error);
  }

  const now = new Date().toISOString();
  const { error: previewError } = await supabase
    .from("chats")
    .update({
      last_message: message,
      last_message_at: now,
      last_message_sender_id: user.id,
      updated_at: now,
    })
    .eq("id", chatId);
  if (previewError) console.error("[portal] message sent but chat preview not updated:", previewError);

  // Your own message should not come back as unread for you.
  await markChatRead(chatId, user.id);

  revalidatePath("/chattar");
  revalidatePath(detailPath);
  succeed(detailPath, "meddelande-skickat");
}
