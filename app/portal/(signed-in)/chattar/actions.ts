"use server";

/**
 * Chat mutations: send a message, and mark a chat read.
 *
 * The two writes a message needs now live in `lib/portal/chat-write.ts`, because the ärende
 * lifecycle sends messages too and a second copy would be free to forget the second write.
 *
 * Who hears about the message lives in `lib/portal/chat-notify.ts`, and it depends on the kind of
 * chat: two of the five are written by a database trigger and were covered from the day portal
 * chat shipped, while the other three were written only by the app's client — so sending in an
 * ärende, the board's room or an activity from the portal reached nobody at all.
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
import { CHAT_MESSAGE_MAX, insertChatMessage } from "@/lib/portal/chat-write";
import { notifyChatMessage } from "@/lib/portal/chat-notify";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  if (message.length > CHAT_MESSAGE_MAX) return failWith(detailPath, "ogiltig");

  const supabase = await portalSupabase();

  // Read before writing: the notification needs the kind of chat this is, and after the insert the
  // policy question is already settled. A chat the admin cannot read is a chat they cannot post in
  // either, so this adds no refusal the message insert would not have produced.
  const { data: chat } = await supabase
    .from("chats")
    .select("context_type, context_id")
    .eq("id", chatId)
    .maybeSingle();

  const { error } = await insertChatMessage(supabase, {
    chatId,
    senderId: user.id,
    message,
  });

  if (error) {
    // messages_insert requires a chat_participants row for this user, so a non-participant lands
    // here rather than being told the chat exists.
    const code = (error as { code?: string }).code;
    return failWith(detailPath, code === "42501" ? "ej-behorig" : "fel", error);
  }

  // Your own message should not come back as unread for you.
  await markChatRead(chatId, user.id);

  let code = "meddelande-skickat";
  const { error: notifyError } = await notifyChatMessage(supabase, {
    chatId,
    contextType: chat?.context_type ?? null,
    contextId: chat?.context_id ?? null,
    senderId: user.id,
    senderName: user.fullName,
    message,
  });
  if (notifyError) {
    console.error("[portal] message sent but notification failed:", notifyError);
    code = "meddelande-skickat-utan-avisering";
  }

  revalidatePath("/chattar");
  revalidatePath(detailPath);
  succeed(detailPath, code);
}
