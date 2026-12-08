"use server";

/**
 * Member mutations.
 *
 * WHAT IS ALLOWED IS NOT DECIDED HERE. `guard_profile_privileged_columns`, a BEFORE UPDATE trigger
 * on `profiles`, is the authority:
 *
 *   - `is_admin`, `admin_confirmation_result*`, `admin_banned*` — only an admin of that profile's
 *     förening, or a super admin, and **never on your own profile**
 *   - `full_name`, `community_id`, `is_super_admin` — super admin only, and never on your own
 *   - `deleted_at` — nobody, ever; only the `delete-account` edge function
 *
 * So the self-checks below are not the protection, they are the error message. Without them the
 * trigger raises 42501 and the admin sees a generic failure; with them they are told plainly that
 * you cannot promote or ban yourself. Mirrors the app's MemberDetail screen operation for
 * operation, so the two surfaces cannot drift into disagreeing about what an admin may do.
 *
 * ## Three of these decisions notify, and they used to notify only from the app
 *
 * Approve, reject and ban each insert a `notificationsv2` row in the app; the portal inserted
 * none. The worst of the three was approval: a neighbour was let into their förening from the
 * portal and never told, because `user_approved_self` is the only row that reaches them and
 * nothing else writes it — no trigger, no cron, no second surface. See `lib/portal/notify.ts` for
 * why one insert is enough and what the database does with it.
 *
 * The other four operations — reset, make/remove admin, super admin — notify nobody here because
 * they notify nobody in the app either. That is a product decision to leave alone, not a gap: the
 * portal's job is to match the app, including where the app says nothing.
 *
 * A failed notification does NOT fail the action. The decision is already written and is the part
 * that cannot be retried safely; the admin is told plainly that the avisering did not go out, which
 * is the one thing only they can decide what to do about.
 */
import { revalidatePath } from "next/cache";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, withScope } from "@/lib/portal/scope";
import { failWith, succeed } from "@/lib/portal/feedback";
import {
  notifyMemberApproved,
  notifyMemberBanned,
  notifyMemberDenied,
  type MemberDecisionNotice,
} from "@/lib/portal/notify";
import type { SupabaseClient } from "@supabase/supabase-js";

const LIST = "/medlemmar";

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Shared preamble: who am I, which förening, which member, and is this me. */
async function openAction(form: FormData) {
  const user = await requirePortalUser();
  const scope = await resolveScope(user, { forening: text(form, "forening") || undefined });
  const memberId = text(form, "id");
  const detailPath = withScope(`${LIST}/${memberId}`, scope, user);
  const listPath = withScope(LIST, scope, user);
  const supabase = await portalSupabase();
  // Where to land afterwards. A decision taken from the *list* must come back to the list: an admin
  // working through eleven new neighbours should not be thrown into eleven detail pages. Anything
  // other than the literal "lista" returns to the member, which is what a detail-page form wants.
  const backPath = text(form, "retur") === "lista" ? listPath : detailPath;
  return { user, scope, memberId, detailPath, listPath, backPath, supabase, valid: UUID.test(memberId) };
}

/**
 * Who to tell, once the decision is written. Returns the error rather than throwing, like the
 * notify helpers themselves.
 */
type Announce = (
  supabase: SupabaseClient,
  notice: MemberDecisionNotice,
) => Promise<{ error: unknown | null }>;

async function applyUpdate(
  patch: Record<string, unknown>,
  form: FormData,
  okCode: string,
  options: { allowSelf?: boolean; superOnly?: boolean; announce?: Announce } = {},
) {
  const ctx = await openAction(form);
  if (!ctx.valid) return failWith(ctx.listPath, "saknas");
  if (!options.allowSelf && ctx.memberId === ctx.user.id) {
    return failWith(ctx.backPath, "egen-profil");
  }
  if (options.superOnly && !ctx.user.isSuperAdmin) {
    return failWith(ctx.backPath, "ej-behorig");
  }

  // `full_name` and `community_id` come back from the UPDATE itself rather than a second read: one
  // round trip, and the values are the ones the write actually saw. Only the notifying actions ask
  // for them — the column-level grants on `profiles` are generous enough that selecting them is
  // free, but a RETURNING clause is still a SELECT, so the policy has to pass for it.
  const returning = options.announce ? "id, full_name, community_id" : "id";
  const { data, error } = await ctx.supabase
    .from("profiles")
    .update(patch)
    .eq("id", ctx.memberId)
    .select(returning);

  if (error) {
    // 42501 is the guard trigger or a policy refusing. Either way: not permitted, not "broken".
    const code = (error as { code?: string }).code;
    return failWith(ctx.backPath, code === "42501" ? "ej-behorig" : "fel", error);
  }
  if (!data || data.length === 0) return failWith(ctx.listPath, "saknas");

  revalidatePath(LIST);
  revalidatePath(`${LIST}/${ctx.memberId}`);

  let code = okCode;
  if (options.announce) {
    const member = data[0] as { full_name?: string | null; community_id?: string | null };
    const { error: notifyError } = await options.announce(ctx.supabase, {
      memberId: ctx.memberId,
      memberName: member.full_name ?? null,
      communityId: member.community_id ?? null,
      senderId: ctx.user.id,
      senderName: ctx.user.fullName,
    });
    if (notifyError) {
      console.error(`[portal] ${okCode} but notification failed:`, notifyError);
      code = `${okCode}-utan-avisering`;
    }
  }

  succeed(ctx.backPath, code);
}

export async function approveMember(form: FormData) {
  const user = await requirePortalUser();
  return applyUpdate(
    {
      admin_confirmation_result: true,
      admin_confirmation_result_at: new Date().toISOString(),
      admin_confirmation_result_by: user.id,
    },
    form,
    "medlem-godkand",
    { announce: notifyMemberApproved },
  );
}

export async function rejectMember(form: FormData) {
  const user = await requirePortalUser();
  return applyUpdate(
    {
      admin_confirmation_result: false,
      admin_confirmation_result_at: new Date().toISOString(),
      admin_confirmation_result_by: user.id,
    },
    form,
    "medlem-nekad",
    { announce: notifyMemberDenied },
  );
}

export async function resetMemberDecision(form: FormData) {
  return applyUpdate(
    {
      admin_confirmation_result: null,
      admin_confirmation_result_at: null,
      admin_confirmation_result_by: null,
    },
    form,
    "medlem-aterstalld",
  );
}

export async function makeAdmin(form: FormData) {
  return applyUpdate({ is_admin: true }, form, "medlem-admin");
}

export async function removeAdmin(form: FormData) {
  return applyUpdate({ is_admin: false }, form, "medlem-ej-admin");
}

export async function banMember(form: FormData) {
  const user = await requirePortalUser();
  return applyUpdate(
    {
      admin_banned: true,
      admin_banned_at: new Date().toISOString(),
      admin_banned_by: user.id,
    },
    form,
    "medlem-avstangd",
    { announce: notifyMemberBanned },
  );
}

export async function unbanMember(form: FormData) {
  return applyUpdate(
    { admin_banned: false, admin_banned_at: null, admin_banned_by: null },
    form,
    "medlem-aterupptagen",
  );
}

/** Staff only. The trigger enforces it too; this is the readable refusal. */
export async function setSuperAdmin(form: FormData) {
  const grant = text(form, "grant") === "true";
  return applyUpdate({ is_super_admin: grant }, form, grant ? "medlem-admin" : "medlem-ej-admin", {
    superOnly: true,
  });
}
