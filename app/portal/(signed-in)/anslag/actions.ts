"use server";

/**
 * Announcement mutations.
 *
 * TWO RULES THAT ARE NOT OBVIOUS, both taken from the app's AnnouncementManagement screen so the
 * two surfaces cannot disagree:
 *
 * 1. **One pinned announcement per förening.** Pinning clears every other pin in the same förening
 *    first. The database does not enforce this — there is no partial unique index — so if this is
 *    ever done in two places, they must both do it, and a second pin would otherwise just appear.
 * 2. **`community_id` comes from the session, never from the form.** A hidden field would be an
 *    access-control surface. RLS would refuse a foreign id anyway
 *    (`auth_user_is_admin() AND community_id = auth_user_community_id()`), but not sending it at
 *    all means there is nothing to refuse.
 */
import { revalidatePath } from "next/cache";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, withScope } from "@/lib/portal/scope";
import { failWith, succeed } from "@/lib/portal/feedback";

const LIST = "/anslag";

/** `<input type="date">` gives `YYYY-MM-DD`; store end-of-day Stockholm so the chosen day counts. */
function expiryToTimestamp(raw: string | null): string | null {
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  // 21:59:59Z is 23:59:59 in CEST and 22:59:59 in CET. Picking the later of the two would push a
  // winter expiry into the next day, so this errs on ending the day slightly early in winter
  // rather than slightly late — an announcement that disappears at 22:59 is a smaller surprise
  // than one that lingers a day.
  return `${raw}T21:59:59.000Z`;
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function createAnnouncement(form: FormData) {
  const user = await requirePortalUser();
  const scope = await resolveScope(user, { forening: text(form, "forening") || undefined });
  const listPath = withScope(LIST, scope, user);

  const content = text(form, "content");
  const headline = text(form, "headline") || null;
  const pin = form.get("pin") === "on";
  const expiration = expiryToTimestamp(text(form, "expiration") || null);

  if (!content) return failWith(listPath, "ogiltig");
  if (!scope.communityId) return failWith(listPath, "ej-behorig");

  const supabase = await portalSupabase();

  if (pin) {
    const { error } = await supabase
      .from("announcements")
      .update({ pin: false })
      .eq("community_id", scope.communityId)
      .eq("pin", true);
    if (error) return failWith(listPath, "fel", error);
  }

  const { error } = await supabase.from("announcements").insert({
    community_id: scope.communityId,
    created_by: user.id,
    content,
    headline,
    pin,
    expiration_date: expiration,
  });
  if (error) return failWith(listPath, "fel", error);

  revalidatePath(LIST);
  succeed(listPath, "anslag-skapat");
}

export async function updateAnnouncement(form: FormData) {
  const user = await requirePortalUser();
  const scope = await resolveScope(user, { forening: text(form, "forening") || undefined });
  const id = Number(text(form, "id"));
  const listPath = withScope(LIST, scope, user);
  const detailPath = withScope(`${LIST}/${id}`, scope, user);

  if (!Number.isFinite(id)) return failWith(listPath, "saknas");

  const content = text(form, "content");
  const headline = text(form, "headline") || null;
  const expiration = expiryToTimestamp(text(form, "expiration") || null);
  if (!content) return failWith(detailPath, "ogiltig");

  const supabase = await portalSupabase();
  // `.select()` so an empty result means "no row was visible or writable to you" rather than
  // silently succeeding. A bare update reports success for zero rows affected.
  const { data, error } = await supabase
    .from("announcements")
    .update({ content, headline, expiration_date: expiration })
    .eq("id", id)
    .select("id");

  if (error) return failWith(detailPath, "fel", error);
  if (!data || data.length === 0) return failWith(listPath, "saknas");

  revalidatePath(LIST);
  succeed(listPath, "anslag-uppdaterat");
}

export async function deleteAnnouncement(form: FormData) {
  const user = await requirePortalUser();
  const scope = await resolveScope(user, { forening: text(form, "forening") || undefined });
  const id = Number(text(form, "id"));
  const listPath = withScope(LIST, scope, user);
  if (!Number.isFinite(id)) return failWith(listPath, "saknas");

  const supabase = await portalSupabase();
  const { data, error } = await supabase.from("announcements").delete().eq("id", id).select("id");

  if (error) return failWith(listPath, "fel", error);
  if (!data || data.length === 0) return failWith(listPath, "saknas");

  revalidatePath(LIST);
  succeed(listPath, "anslag-borttaget");
}

export async function setAnnouncementPin(form: FormData) {
  const user = await requirePortalUser();
  const scope = await resolveScope(user, { forening: text(form, "forening") || undefined });
  const id = Number(text(form, "id"));
  const pin = text(form, "pin") === "true";
  const listPath = withScope(LIST, scope, user);

  if (!Number.isFinite(id)) return failWith(listPath, "saknas");

  const supabase = await portalSupabase();

  // Read the row's own community rather than assuming the scope's: a super admin can see
  // announcements outside the selected förening, and clearing pins in the wrong one would unpin
  // somebody else's notice board.
  const { data: row, error: readError } = await supabase
    .from("announcements")
    .select("id, community_id")
    .eq("id", id)
    .maybeSingle();

  if (readError) return failWith(listPath, "fel", readError);
  if (!row) return failWith(listPath, "saknas");

  if (pin) {
    const { error } = await supabase
      .from("announcements")
      .update({ pin: false })
      .eq("community_id", row.community_id)
      .eq("pin", true);
    if (error) return failWith(listPath, "fel", error);
  }

  const { data, error } = await supabase
    .from("announcements")
    .update({ pin })
    .eq("id", id)
    .select("id");

  if (error) return failWith(listPath, "fel", error);
  if (!data || data.length === 0) return failWith(listPath, "saknas");

  revalidatePath(LIST);
  succeed(listPath, pin ? "anslag-fastnalat" : "anslag-losnalat");
}
