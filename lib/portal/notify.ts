/**
 * Notifications the portal sends, shaped exactly like the app's.
 *
 * The app's admin screens insert a notification after acting; the portal did not, so an admin who
 * worked from the portal acted silently. Same förening, same table, two different outcomes
 * depending on which surface the admin happened to use — which is the kind of difference nobody
 * discovers until a board wonders why their notice went unread, or a new neighbour waits a week
 * for an answer that was given on day one.
 *
 * ## The one rule that decides whether a notification exists
 *
 * A notification exists only if someone inserts into `notificationsv2`. Exactly ONE trigger on a
 * source table does that: `trigger_notify_member_thread_message` on `messages`, from the app
 * repo's 20261112190000, and it is scoped to the two member-thread chat kinds. Everything else
 * that writes `notificationsv2` is a fan-out trigger ON `notificationsv2` itself. So for every
 * other event the client is the only writer — and before this file, the portal was a client that
 * did not write.
 *
 * ## How a row reaches more than one person
 *
 * The portal inserts ONE row and lets the database fan it out. `target_type` picks the audience:
 *
 *   - `community_all`    -> one `individual` row per profile in the förening (`target_id`)
 *   - `brf_admin_group`  -> one per admin of the förening
 *   - `individual`       -> `recipient_id`, no fan-out
 *
 * Each fan-out trigger excludes the sender and skips anyone whose `notification_preferences` row
 * for the event has `enabled = false`. `trigger_send_push_notification` then fires on each
 * individual row and POSTs to the `send-push-notifications` edge function. So there is nothing to
 * call and no function to invoke: insert the row and push happens. Writing the fan-out here would
 * duplicate a trigger and race with it.
 *
 * An `individual` row is the exception that needs work on this side: nothing fans it out, so
 * nothing checks the recipient's preferences either. `isEventEnabledForUser` below is that check.
 * It goes through the `notification_event_enabled` function rather than reading the table, because
 * the table is no longer readable — see that function's own note.
 *
 * ## Why every shape is copied rather than derived
 *
 * Every field below was read off real app-created rows, not inferred from the app's TypeScript.
 * Three places where that mattered:
 *
 *   - `announcementId` is a **number** in `action_data`. The app's own type annotation says
 *     `string`, but the value comes from a bigint column and lands as a number. The stored rows
 *     say `12`, not `"12"`.
 *   - `title` and `body` are empty strings, not null. The columns are NOT NULL, and localized copy
 *     is rendered at read and push time from `event_type` + `action_data`.
 *   - `icon` is per CATEGORY, not per event: `getNotificationIcon` looks the event's template up
 *     and returns its category's icon. Announcements are category ACTIVITIES, hence `clipboard`
 *     rather than anything announcement-shaped; the member decisions are ADMIN, hence `shield`.
 *
 * Every row's copy is rendered from `action_data`, so a key that is missing or empty reaches a
 * member as a raw `{{placeholder}}`. That has happened twice in this product's history, which is
 * why `tests/notifications/notificationCopy.test.ts` exists in the app repo, and why every name
 * below has a non-empty fallback.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** 30 days, as `expires_in_hours` defaults to in the app's NotificationService. */
const EXPIRY_HOURS = 720;

/** The app truncates to 20 characters and appends an ellipsis. Matched exactly. */
export const ANNOUNCEMENT_PREVIEW_MAX = 20;

/**
 * Fallbacks for a name the database does not have, taken from the app's Swedish locale:
 * `common.unknownUser`, `common.anAdmin`, `common.anAdministrator`.
 *
 * The app renders these in the SENDER's language and stores the result, so a member reading in
 * English already sees "En admin" when a Swedish admin approved them. That is a pre-existing wart
 * in the data model, not something the portal gets to fix by picking differently — the portal is
 * Swedish-only, so using the Swedish strings is exactly what a Swedish admin's app would store.
 */
const UNNAMED_SENDER = "Admin";
const UNKNOWN_MEMBER = "Okänd användare";
const UNNAMED_ADMIN = "En admin";
/** The app uses the longer form for the member's own copy. Matched. */
const UNNAMED_ADMIN_SELF = "En administratör";

/** Category icons, from the app's `categoryDisplayConfig`. */
const ICON_ACTIVITIES = "clipboard";
const ICON_ADMIN = "shield";
const ICON_REPORTS = "flag";

/** The app slices a chat message to 100 characters for the preview. Matched. */
export const MESSAGE_PREVIEW_MAX = 100;

type Row = {
  event_type: string;
  title: string;
  body: string;
  sender_id: string;
  recipient_id: string | null;
  target_type: string;
  target_id: string | null;
  action_url: string | null;
  action_data: Record<string, unknown>;
  icon: string;
  image_url: null;
  expires_at: string;
};

/**
 * The parts every row shares. Written as one helper so a future event cannot quietly forget
 * `title: ""` or the expiry and still typecheck.
 */
function row(parts: {
  eventType: string;
  senderId: string;
  recipientId?: string | null;
  targetType: string;
  targetId?: string | null;
  actionUrl?: string | null;
  data: Record<string, unknown>;
  icon: string;
}): Row {
  return {
    event_type: parts.eventType,
    // NOT NULL columns. Copy is rendered from event_type + action_data at read and push time.
    title: "",
    body: "",
    sender_id: parts.senderId,
    recipient_id: parts.recipientId ?? null,
    target_type: parts.targetType,
    target_id: parts.targetId ?? null,
    action_url: parts.actionUrl ?? null,
    action_data: parts.data,
    icon: parts.icon,
    image_url: null,
    expires_at: new Date(Date.now() + EXPIRY_HOURS * 3600 * 1000).toISOString(),
  };
}

function name(value: string | null | undefined, fallback: string): string {
  return value?.trim() || fallback;
}

/**
 * Whether an event is enabled for one person. Fallbacks included: no stored preference means
 * enabled, and a failed lookup means enabled. Erring towards sending is deliberate — a notification
 * someone did not want is a smaller harm than silently dropping the one telling them they have been
 * let into their förening.
 *
 * Only needed for `individual` rows. The fan-out triggers do this themselves for the group targets,
 * which is also why this is the only place in the portal that needs to know someone ELSE's
 * preference.
 *
 * IT ASKS A FUNCTION RATHER THAN READING THE TABLE, and that is the whole point of this indirection.
 * `notification_preferences` used to be `SELECT USING (true)` — every signed-in account could read
 * everyone's notification settings across every förening — and this function was the only
 * cross-user reader anywhere, app included. Migration `20261208200000` in grannsam-app scoped the
 * policy to own-rows and added `notification_event_enabled(uuid, notification_event_type)`,
 * SECURITY DEFINER, which answers the one boolean without exposing the row. It answers truthfully
 * to the owner, a super admin, or an admin of that profile's community — the portal's caller is
 * always an admin acting on a member of their own förening — and returns the default to anyone
 * else, so it cannot be used to enumerate someone's settings one event at a time.
 *
 * Safe in either deploy order, which is this project's bar for a narrowed read policy
 * (see grannsam-app `20261116112000`): against a backend without the function the RPC fails, which
 * lands on the same `return true` a missing preference does. So an early portal deploy over-notifies
 * at worst; it never drops a notification and never errors a member decision.
 */
async function isEventEnabledForUser(
  supabase: SupabaseClient,
  profileId: string,
  eventType: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("notification_event_enabled", {
    p_profile_id: profileId,
    p_event_type: eventType,
  });

  if (error) {
    console.error(`[portal] could not read ${eventType} preference for ${profileId}:`, error);
    return true;
  }
  // The function is NOT NULL by construction, but a null would mean "no answer", not "disabled".
  return data !== false;
}

/** Inserts rows and reports the first failure. No `.select()`: see `notifyNewAnnouncement`. */
async function insertRows(
  supabase: SupabaseClient,
  rows: Row[],
): Promise<{ error: unknown | null }> {
  if (rows.length === 0) return { error: null };
  const { error } = await supabase.from("notificationsv2").insert(rows);
  return { error: error ?? null };
}

// ---------------------------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------------------------

/**
 * `content.substring(0, 20) + (content.length > 20 ? '...' : '')` — three periods, not an ellipsis
 * character, because that is what the stored rows contain.
 */
export function announcementPreview(content: string): string {
  return (
    content.substring(0, ANNOUNCEMENT_PREVIEW_MAX) +
    (content.length > ANNOUNCEMENT_PREVIEW_MAX ? "..." : "")
  );
}

export type NewAnnouncementNotice = {
  communityId: string;
  senderId: string;
  senderName: string | null;
  announcementId: number;
  content: string;
};

/**
 * The row, built separately from the write so it can be read and compared against the app's
 * without a database.
 */
export function newAnnouncementRow(notice: NewAnnouncementNotice) {
  return row({
    eventType: "new_announcement",
    senderId: notice.senderId,
    targetType: "community_all",
    targetId: notice.communityId,
    actionUrl: `/announcements/${notice.announcementId}`,
    data: {
      userName: name(notice.senderName, UNNAMED_SENDER),
      announcementPreview: announcementPreview(notice.content),
      // A number, matching the stored rows. See the header.
      announcementId: notice.announcementId,
    },
    icon: ICON_ACTIVITIES,
  });
}

/**
 * Tells a förening about a new announcement.
 *
 * Returns the error rather than throwing, because the caller has already published the announcement
 * by this point: a failure here must not look like the anslag failed. No `.select()` — the app
 * leaves it off too, and a RETURNING clause would need the SELECT policy to pass as well as INSERT.
 */
export async function notifyNewAnnouncement(
  supabase: SupabaseClient,
  notice: NewAnnouncementNotice,
): Promise<{ error: unknown | null }> {
  return insertRows(supabase, [newAnnouncementRow(notice)]);
}

// ---------------------------------------------------------------------------------------------
// Member decisions
// ---------------------------------------------------------------------------------------------

export type MemberDecisionNotice = {
  /** The profile being decided about. */
  memberId: string;
  memberName: string | null;
  /**
   * The förening the decision belongs to — `brf_admin_group` fans out over this. Read off the
   * MEMBER's profile, not the acting admin's: for a förening admin the two are the same, and for a
   * super admin acting across föreningar the member's own is the correct audience. The app reads it
   * from the admin's user context, which is only right because the app has no cross-förening admin.
   *
   * Nullable because the column is. A profile in the approval queue always has one, so this is a
   * guard rather than a case — but a `brf_admin_group` row with a null `target_id` would fan out to
   * nobody, which is a notification that silently does not exist. Better to know which rows were
   * skipped and say so.
   */
  communityId: string | null;
  /** The acting admin. */
  senderId: string;
  senderName: string | null;
};

/** The app's deep link for all three board-facing decisions. */
function memberActionUrl(memberId: string): string {
  return `/admin/membermanagement/${memberId}`;
}

/**
 * Approving someone writes TWO rows, and that is not redundancy.
 *
 * `user_approval` is the board's audit line — "X was approved by Y" — so the other admins see that
 * the queue moved and who moved it. `user_approved_self` is the only one the new neighbour
 * receives, and it is the one that matters: before this, approving from the portal let someone into
 * their förening without telling them.
 *
 * The app sends both from MemberManagement and MemberDetail, in this order.
 *
 * With no `communityId` only the member's own row is built: see the field's comment.
 */
export function memberApprovedRows(notice: MemberDecisionNotice): Row[] {
  const board = notice.communityId
    ? [boardDecisionRow("user_approval", notice, notice.communityId)]
    : [];
  return [
    ...board,
    row({
      eventType: "user_approved_self",
      senderId: notice.senderId,
      recipientId: notice.memberId,
      targetType: "individual",
      // The app passes no actionUrl for this one, so the stored rows have action_url null. Tapping
      // the notification opens the app, which is where an approved member wants to be anyway.
      data: { adminName: name(notice.senderName, UNNAMED_ADMIN_SELF) },
      icon: ICON_ADMIN,
    }),
  ];
}

/** The three board-facing decisions differ only in `event_type`. */
function boardDecisionRow(
  eventType: "user_approval" | "user_denied" | "user_banned",
  notice: MemberDecisionNotice,
  communityId: string,
): Row {
  return row({
    eventType,
    senderId: notice.senderId,
    targetType: "brf_admin_group",
    targetId: communityId,
    actionUrl: memberActionUrl(notice.memberId),
    data: {
      userName: name(notice.memberName, UNKNOWN_MEMBER),
      adminName: name(notice.senderName, UNNAMED_ADMIN),
    },
    icon: ICON_ADMIN,
  });
}

export function memberDeniedRows(notice: MemberDecisionNotice): Row[] {
  return notice.communityId ? [boardDecisionRow("user_denied", notice, notice.communityId)] : [];
}

export function memberBannedRows(notice: MemberDecisionNotice): Row[] {
  return notice.communityId ? [boardDecisionRow("user_banned", notice, notice.communityId)] : [];
}

/**
 * Tells the board, and the new neighbour, that a member was approved.
 *
 * The member's own row is dropped if they have turned the event off — the app checks the same
 * preference before inserting, and this is an `individual` row, so no trigger would check it later.
 * The board's row still goes out: the fan-out honours each admin's preference individually.
 */
export async function notifyMemberApproved(
  supabase: SupabaseClient,
  notice: MemberDecisionNotice,
): Promise<{ error: unknown | null }> {
  const wanted = await isEventEnabledForUser(supabase, notice.memberId, "user_approved_self");
  const rows = memberApprovedRows(notice).filter(
    (r) => wanted || r.event_type !== "user_approved_self",
  );
  return insertRows(supabase, rows);
}

/**
 * Tells the board a membership request was turned down.
 *
 * Only the board. The app does not tell the person they were denied, and the portal must not
 * invent that: a rejection delivered as a push, with no context and nobody to reply to, is a
 * product decision rather than a missing insert.
 */
export async function notifyMemberDenied(
  supabase: SupabaseClient,
  notice: MemberDecisionNotice,
): Promise<{ error: unknown | null }> {
  return insertRows(supabase, memberDeniedRows(notice));
}

/** Tells the board a member was suspended. Board only, for the same reason as a denial. */
export async function notifyMemberBanned(
  supabase: SupabaseClient,
  notice: MemberDecisionNotice,
): Promise<{ error: unknown | null }> {
  return insertRows(supabase, memberBannedRows(notice));
}

// ---------------------------------------------------------------------------------------------
// Report (ärende) chat
// ---------------------------------------------------------------------------------------------

export type ReportMessageNotice = {
  /** The support chat the message landed in — `target_id`, and what the deep link points at. */
  chatId: string;
  /** The filer. The only recipient: this is an `individual` row with no fan-out. */
  recipientId: string;
  senderId: string;
  senderName: string | null;
  reportTitle: string | null;
  /** The full message; truncated here the way the app truncates it. */
  message: string;
};

export function reportMessageRow(notice: ReportMessageNotice): Row {
  return row({
    eventType: "new_report_message",
    senderId: notice.senderId,
    recipientId: notice.recipientId,
    targetType: "individual",
    // Both are set on this event: `recipient_id` is who hears about it, `target_id` is which chat
    // it is about. The app passes `chatId` as target_id and lets recipient_id force the target type
    // to individual — so a stored row carries both, and the consolidation cron reads target_id.
    targetId: notice.chatId,
    actionUrl: `/inbox/${notice.chatId}`,
    data: {
      senderName: name(notice.senderName, UNNAMED_SENDER),
      messagePreview: notice.message.slice(0, MESSAGE_PREVIEW_MAX),
      // `title` here is the REPORT's title, not a notification title. The app's key, kept.
      title: notice.reportTitle ?? "",
    },
    icon: ICON_REPORTS,
  });
}

/**
 * Tells the filer about a message in their ärende.
 *
 * Dropped if they have turned the event off: an `individual` row has no fan-out, so nothing else
 * would check. The app checks the same preference before inserting.
 */
export async function notifyReportMessage(
  supabase: SupabaseClient,
  notice: ReportMessageNotice,
): Promise<{ error: unknown | null }> {
  const wanted = await isEventEnabledForUser(supabase, notice.recipientId, "new_report_message");
  return insertRows(supabase, wanted ? [reportMessageRow(notice)] : []);
}

// ---------------------------------------------------------------------------------------------
// Chat threads the database does not cover
// ---------------------------------------------------------------------------------------------

export type AdminGroupChatNotice = {
  /** The board whose room this is. `brf_admin_group` fans out over it. */
  communityId: string;
  chatId: string;
  senderId: string;
  senderName: string | null;
  message: string;
};

export function adminGroupChatRow(notice: AdminGroupChatNotice): Row {
  return row({
    eventType: "admin_group_chat",
    senderId: notice.senderId,
    targetType: "brf_admin_group",
    targetId: notice.communityId,
    actionUrl: `/inbox/${notice.chatId}`,
    data: {
      senderName: name(notice.senderName, UNNAMED_SENDER),
      messagePreview: notice.message.slice(0, MESSAGE_PREVIEW_MAX),
    },
    icon: ICON_ADMIN,
  });
}

/** Tells the board about a message in their own room. Fan-out honours each admin's preference. */
export async function notifyAdminGroupChat(
  supabase: SupabaseClient,
  notice: AdminGroupChatNotice,
): Promise<{ error: unknown | null }> {
  return insertRows(supabase, [adminGroupChatRow(notice)]);
}

export type ActivityMessageNotice = {
  engagementId: string;
  activityTitle: string | null;
  senderId: string;
  senderName: string | null;
  message: string;
};

function activityMessageRow(
  eventType: "new_activity_message_owner" | "new_activity_message_participants",
  notice: ActivityMessageNotice,
  recipientId: string | null,
): Row {
  return row({
    eventType,
    senderId: notice.senderId,
    recipientId,
    targetType: recipientId ? "individual" : "engagement_participants",
    targetId: notice.engagementId,
    actionUrl: `/engagements/${notice.engagementId}/chat`,
    data: {
      activityTitle: notice.activityTitle ?? "",
      senderName: name(notice.senderName, UNNAMED_SENDER),
      messagePreview: notice.message.slice(0, MESSAGE_PREVIEW_MAX),
    },
    icon: ICON_ACTIVITIES,
  });
}

/**
 * Tells the activity's owner directly. The caller decides whether to send at all — the app skips
 * it when the owner is the sender or is looking at the chat.
 */
export async function notifyActivityMessageOwner(
  supabase: SupabaseClient,
  notice: ActivityMessageNotice,
  ownerId: string,
): Promise<{ error: unknown | null }> {
  const wanted = await isEventEnabledForUser(supabase, ownerId, "new_activity_message_owner");
  return insertRows(
    supabase,
    wanted ? [activityMessageRow("new_activity_message_owner", notice, ownerId)] : [],
  );
}

/**
 * Tells everyone taking part. One row; the fan-out picks the participants, skips the sender and —
 * unlike the owner row above — skips anyone currently looking at the chat, which is why there is no
 * viewer check on this side.
 */
export async function notifyActivityMessageParticipants(
  supabase: SupabaseClient,
  notice: ActivityMessageNotice,
): Promise<{ error: unknown | null }> {
  return insertRows(supabase, [
    activityMessageRow("new_activity_message_participants", notice, null),
  ]);
}
