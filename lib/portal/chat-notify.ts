/**
 * Who hears about a message sent from the portal, decided by the kind of chat it was sent in.
 *
 * ## Two of five kinds were already covered, and only by accident of history
 *
 * A notification exists only if something inserts into `notificationsv2`. Exactly ONE trigger on a
 * source table does that — `trigger_notify_member_thread_message` on `messages`, from the app
 * repo's 20261112190000 — and it is scoped to `admin_direct` and `board_member`. So those two
 * kinds have worked from the portal since the day portal chat shipped, for free. The other three
 * are written by the app's CLIENT, in ChatContainer, and the portal is a client that did not write
 * them:
 *
 *   admin_direct   Medlem ↔ styrelsen    database trigger        -> already covered
 *   board_member   Styrelsemedlem        database trigger        -> already covered
 *   support        Ärende                client: reportMessage   -> was SILENT from the portal
 *   admin_group    Styrelsen             client: adminGroupChat  -> was SILENT from the portal
 *   engagement     Aktivitet             client: activityMessage -> was SILENT from the portal
 *
 * The portal lists every chat an admin takes part in, with no `context_type` filter, so all five
 * are sendable from it. An admin answering a resident's ärende from the portal reached nobody.
 *
 * ## Why this is not a database trigger, although it probably should be one day
 *
 * The obvious move is to widen 20261112190000 to the other three kinds and delete the client
 * copies. That migration's own argument applies verbatim to a second client: "whether you get
 * notified depends on which JavaScript bundle the SENDER happens to be running is not a property
 * worth keeping."
 *
 * It does not work yet, and the reason is in that migration's own safety table. The member-thread
 * move was safe because the old bundle sent NOTHING for those kinds — so the trigger could only
 * add. For these three the old bundle DOES send. A trigger plus the client removal would mean
 * every member still on the previous OTA gets each message twice, for as long as adoption takes:
 * two pushes, double unread counts. Duplicated notifications are precisely the failure this
 * product has just finished fixing in the other direction, and the staged version — trigger, then
 * client removal a release later, with a dedupe guard in between — is its own change with its own
 * migration and its own rollout.
 *
 * So the portal writes them, the shapes are copied from real rows, and consolidating into the
 * database stays a follow-up rather than a thing half-done.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  notifyActivityMessageOwner,
  notifyActivityMessageParticipants,
  notifyAdminGroupChat,
  notifyReportMessage,
} from "./notify";

/** Every kind a chat can be. Kept as a union so the switch below cannot silently gain a hole. */
export type ChatContextType =
  | "engagement"
  | "support"
  | "admin_group"
  | "admin_direct"
  | "board_member";

/**
 * 90 seconds, as the app's `ACTIVE_VIEWER_TIMEOUT_MS` — 30s of grace above its 60s heartbeat.
 * Shorter and a reader who just closed the chat gets nothing; longer and a stale row suppresses a
 * real notification.
 */
const ACTIVE_VIEWER_WINDOW_MS = 90 * 1000;

/**
 * Whether someone is looking at this chat right now, mirroring the app's `isActiveViewer`
 * including its fallback: a failed lookup means NOT active, so the notification is sent. Erring
 * towards sending is right — the cost is a redundant badge, against a message nobody learns about.
 */
async function isActiveViewer(
  supabase: SupabaseClient,
  chatId: string,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("active_chat_viewers")
    .select("last_active_at")
    .eq("chat_id", chatId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return false;
  const lastActive = new Date((data as { last_active_at: string }).last_active_at).getTime();
  return Number.isFinite(lastActive) && lastActive > Date.now() - ACTIVE_VIEWER_WINDOW_MS;
}

export type SentMessage = {
  chatId: string;
  contextType: string | null;
  /** `chats.context_id`: the engagement, the report, the community or the member, per kind. */
  contextId: string | null;
  senderId: string;
  senderName: string | null;
  message: string;
};

/**
 * Tells whoever the app would have told.
 *
 * Returns the first error. The message is already sent by this point, so a failure here must not
 * look like the message failed.
 */
export async function notifyChatMessage(
  supabase: SupabaseClient,
  sent: SentMessage,
): Promise<{ error: unknown | null }> {
  const kind = sent.contextType as ChatContextType | null;
  if (!kind || !sent.contextId) return { error: null };

  switch (kind) {
    case "admin_direct":
    case "board_member":
      // Deliberately nothing: the DATABASE writes this one, from a trigger on `messages`, so it
      // cannot depend on which client sent the message. See the header.
      return { error: null };

    case "support":
      return notifySupportChat(supabase, sent);

    case "admin_group":
      return notifyAdminGroupChat(supabase, {
        // `context_id` IS the förening for this kind — see the `chats_insert` policy. Read off the
        // chat rather than the acting admin's own förening, so a super admin writing in another
        // board's room notifies THAT board.
        communityId: sent.contextId,
        chatId: sent.chatId,
        senderId: sent.senderId,
        senderName: sent.senderName,
        message: sent.message,
      });

    case "engagement":
      return notifyEngagementChat(supabase, sent);

    default: {
      // Exhaustiveness check, copied from the app's own switch and for the app's own reason: that
      // switch had no default, so `admin_direct` was added as a chat kind and notified nobody —
      // silently, because a switch matching nothing just falls through. This stops compiling the
      // moment a sixth kind exists with no case here.
      const unhandled: never = kind;
      console.warn("[portal] no notification wired for chat kind:", unhandled);
      return { error: null };
    }
  }
}

/**
 * An ärende's thread: one notification, to the other party.
 *
 * The recipient is "whoever is not the sender", exactly as the app has it — the filer normally, but
 * the assigned admin when an ADMIN filed the report, which happens and is why this is not simply
 * `report.user_id`.
 */
async function notifySupportChat(
  supabase: SupabaseClient,
  sent: SentMessage,
): Promise<{ error: unknown | null }> {
  const { data, error } = await supabase
    .from("reports")
    .select("user_id, admin_id, title")
    .eq("id", sent.contextId as string)
    .maybeSingle();
  if (error) return { error };
  if (!data) return { error: null };

  const report = data as { user_id: string | null; admin_id: string | null; title: string | null };
  const recipientId = sent.senderId === report.user_id ? report.admin_id : report.user_id;
  // No admin has taken the ärende yet, so there is nobody on the other side of it.
  if (!recipientId || recipientId === sent.senderId) return { error: null };

  // This event is an `individual` row with no fan-out, so nothing downstream would skip a reader
  // who is already looking at the thread. The app checks here for the same reason.
  if (await isActiveViewer(supabase, sent.chatId, recipientId)) return { error: null };

  return notifyReportMessage(supabase, {
    chatId: sent.chatId,
    recipientId,
    senderId: sent.senderId,
    senderName: sent.senderName,
    reportTitle: report.title,
    message: sent.message,
  });
}

/**
 * An activity's thread: the owner directly, and everyone taking part.
 *
 * Two rows because the app sends two, and they are not the same notification — the owner's says
 * somebody wrote in THEIR activity, the participants' that somebody wrote in one they joined. The
 * owner is skipped when they sent the message or are reading the thread; the participants' row is
 * one `engagement_participants` row and the fan-out does both of those checks itself.
 */
async function notifyEngagementChat(
  supabase: SupabaseClient,
  sent: SentMessage,
): Promise<{ error: unknown | null }> {
  const { data, error } = await supabase
    .from("engagements")
    .select("created_by, title")
    .eq("id", sent.contextId as string)
    .maybeSingle();
  if (error) return { error };
  if (!data) return { error: null };

  const engagement = data as { created_by: string | null; title: string | null };
  const notice = {
    engagementId: sent.contextId as string,
    activityTitle: engagement.title,
    senderId: sent.senderId,
    senderName: sent.senderName,
    message: sent.message,
  };

  if (
    engagement.created_by &&
    engagement.created_by !== sent.senderId &&
    !(await isActiveViewer(supabase, sent.chatId, engagement.created_by))
  ) {
    const { error: ownerError } = await notifyActivityMessageOwner(
      supabase,
      notice,
      engagement.created_by,
    );
    if (ownerError) return { error: ownerError };
  }

  return notifyActivityMessageParticipants(supabase, notice);
}
