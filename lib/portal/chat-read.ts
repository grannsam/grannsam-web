/**
 * Marking a chat read.
 *
 * Deliberately NOT in the `"use server"` actions module. Every export of such a module becomes a
 * callable endpoint, and this function takes a user id — so exporting it there would publish an
 * endpoint whose arguments invite "mark it read for someone else". `chat_participants_update`
 * (`user_id = auth.uid()`) would refuse, so nothing could come of it; the point is not to publish
 * the invitation in the first place. The page and the send action both import it from here.
 */
import { portalSupabase } from "./supabase";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function markChatRead(chatId: string, userId: string): Promise<void> {
  if (!UUID.test(chatId)) return;

  const supabase = await portalSupabase();
  const { error } = await supabase
    .from("chat_participants")
    .update({ last_read_at: new Date().toISOString() })
    .eq("chat_id", chatId)
    .eq("user_id", userId);

  // Not worth failing a page render over: the thread is readable, it just stays bold in the list.
  if (error) console.error("[portal] could not mark the chat read:", error);
}
