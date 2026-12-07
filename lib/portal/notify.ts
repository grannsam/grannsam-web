/**
 * Notifications the portal sends, shaped exactly like the app's.
 *
 * The app's AnnouncementManagement screen inserts a notification after creating an announcement;
 * the portal did not, so an anslag published from the portal reached nobody. Same förening, same
 * table, two different outcomes depending on which surface the admin happened to use — which is
 * the kind of difference nobody discovers until a board wonders why their notice went unread.
 *
 * ## How one row reaches a whole förening
 *
 * The portal inserts ONE row with `target_type: 'community_all'` and no recipient. The database
 * does the rest, and it is worth knowing that it does:
 *
 *   1. `trigger_v2_function_notifications_handle_target_community_all` fans the row out into one
 *      `individual` row per profile in `target_id`, excluding the sender, skipping anyone whose
 *      `notification_preferences` row for this event has `enabled = false`.
 *   2. `trigger_send_push_notification` fires on each of those individual rows and POSTs to the
 *      `send-push-notifications` edge function.
 *
 * So there is nothing to call and no function to invoke: insert the template row and push happens.
 * Writing the fan-out here instead would duplicate a trigger and race with it.
 *
 * ## Why the shape is copied rather than derived
 *
 * Every field below was read off real app-created rows in production, not inferred from the app's
 * TypeScript. Two places where that mattered:
 *
 *   - `announcementId` is a **number** in `action_data`. The app's own type annotation says
 *     `string`, but the value comes from a bigint column and lands as a number. The stored rows
 *     say `12`, not `"12"`.
 *   - `title` and `body` are empty strings, not null. The columns are NOT NULL, and localized copy
 *     is rendered at read and push time from `event_type` + `action_data`.
 *
 * `body` for this event is `Admin {{userName}} tillkännagav: "{{announcementPreview}}"`, so both
 * keys must be present and non-empty or a member receives a push with a raw `{{placeholder}}` in
 * it. That has happened twice in this product's history, which is why
 * `tests/notifications/notificationCopy.test.ts` exists in the app repo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** The app truncates to 20 characters and appends an ellipsis. Matched exactly. */
export const ANNOUNCEMENT_PREVIEW_MAX = 20;

/** 30 days, as `expires_in_hours` defaults to in the app's NotificationService. */
const EXPIRY_HOURS = 720;

/** Fallback sender name, as the app's `fullName || 'Admin'`. Never an empty `{{userName}}`. */
const UNNAMED_SENDER = "Admin";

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
  return {
    event_type: "new_announcement" as const,
    // NOT NULL columns. Copy is rendered from event_type + action_data at read and push time.
    title: "",
    body: "",
    sender_id: notice.senderId,
    recipient_id: null,
    target_type: "community_all" as const,
    target_id: notice.communityId,
    action_url: `/announcements/${notice.announcementId}`,
    action_data: {
      userName: notice.senderName?.trim() || UNNAMED_SENDER,
      announcementPreview: announcementPreview(notice.content),
      // A number, matching the stored rows. See the header.
      announcementId: notice.announcementId,
    },
    icon: "clipboard",
    image_url: null,
    expires_at: new Date(Date.now() + EXPIRY_HOURS * 3600 * 1000).toISOString(),
  };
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
  const { error } = await supabase.from("notificationsv2").insert(newAnnouncementRow(notice));
  return { error: error ?? null };
}
