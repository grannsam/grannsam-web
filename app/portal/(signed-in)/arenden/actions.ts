"use server";

/**
 * Report (ärende) mutations.
 *
 * The lifecycle is the app's, from ReportedIssueDetail.tsx, and the portal must not invent a
 * fourth state or a different transition:
 *
 *   pending  --take-->  ongoing  --resolve-->  resolved
 *                                \--put down-> put_down
 *   resolved | put_down  --reopen-->  ongoing
 *
 * `admin_id` is set on every transition, not only on take, because the app does the same: the
 * person who closed an ärende is the one the member is told about, and a hand-off mid-ärende would
 * otherwise still credit whoever first accepted it.
 *
 * `resolved_at` is cleared on reopen. It is not decoration — the home page counts "olösta ärenden"
 * as `resolved_at is null`, so leaving it set would reopen an ärende that still reads as closed.
 *
 * ONLY FOUR COLUMNS MAY BE WRITTEN, and not because of RLS. `authenticated` has no table-level
 * UPDATE on `reports` at all; it has a **column-level** grant on exactly
 * `status, admin_id, admin_accepted_at, resolved_at`. Touching any other column — `updated_at`
 * seemed harmless — fails the whole statement with `permission denied for table reports`, which
 * reads like a policy problem and is not one. Measured on dev 2026-12-04, after this action was
 * written with `updated_at` in the patch and refused every time. The app's ReportedIssueDetail
 * writes exactly these four, which is why it has never hit this.
 */
import { revalidatePath } from "next/cache";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, withScope } from "@/lib/portal/scope";
import { failWith, succeed } from "@/lib/portal/feedback";

const LIST = "/arenden";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function transition(form: FormData, patch: Record<string, unknown>, okCode: string) {
  const user = await requirePortalUser();
  const scope = await resolveScope(user, { forening: text(form, "forening") || undefined });
  const id = text(form, "id");
  const listPath = withScope(LIST, scope, user);
  const detailPath = withScope(`${LIST}/${id}`, scope, user);

  if (!UUID.test(id)) return failWith(listPath, "saknas");

  const supabase = await portalSupabase();
  const { data, error } = await supabase
    .from("reports")
    .update({ ...patch, admin_id: user.id })
    .eq("id", id)
    .select("id");

  if (error) {
    const code = (error as { code?: string }).code;
    return failWith(detailPath, code === "42501" ? "ej-behorig" : "fel", error);
  }
  if (!data || data.length === 0) return failWith(listPath, "saknas");

  revalidatePath(LIST);
  revalidatePath(`${LIST}/${id}`);
  succeed(detailPath, okCode);
}

export async function takeReport(form: FormData) {
  return transition(
    form,
    { status: "ongoing", admin_accepted_at: new Date().toISOString() },
    "arende-overtaget",
  );
}

export async function resolveReport(form: FormData) {
  return transition(
    form,
    { status: "resolved", resolved_at: new Date().toISOString() },
    "arende-lost",
  );
}

export async function putDownReport(form: FormData) {
  return transition(
    form,
    { status: "put_down", resolved_at: new Date().toISOString() },
    "arende-avskrivet",
  );
}

export async function reopenReport(form: FormData) {
  return transition(form, { status: "ongoing", resolved_at: null }, "arende-aterupptaget");
}
