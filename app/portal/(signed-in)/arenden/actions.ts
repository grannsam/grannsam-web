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
import { announceReportDecision, type ReportDecision } from "@/lib/portal/report-chat";

const LIST = "/arenden";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function transition(
  form: FormData,
  patch: Record<string, unknown>,
  okCode: string,
  decision?: ReportDecision,
) {
  const user = await requirePortalUser();
  const scope = await resolveScope(user, { forening: text(form, "forening") || undefined });
  const id = text(form, "id");
  const listPath = withScope(LIST, scope, user);
  const detailPath = withScope(`${LIST}/${id}`, scope, user);

  if (!UUID.test(id)) return failWith(listPath, "saknas");

  const supabase = await portalSupabase();
  // The RETURNING clause carries what the announcement needs — the filer, their name and their
  // language — so there is no second read. Four columns may be WRITTEN (see above); reading more
  // than four back is fine, because that is the SELECT policy's business and it allows the whole
  // row. The embed is the same one the detail page uses.
  const returning = decision
    ? "id, title, user_id, reporter:user_id (full_name, preferred_language)"
    : "id";
  const { data, error } = await supabase
    .from("reports")
    .update({ ...patch, admin_id: user.id })
    .eq("id", id)
    .select(returning);

  if (error) {
    const code = (error as { code?: string }).code;
    return failWith(detailPath, code === "42501" ? "ej-behorig" : "fel", error);
  }
  if (!data || data.length === 0) return failWith(listPath, "saknas");

  revalidatePath(LIST);
  revalidatePath(`${LIST}/${id}`);

  let code = okCode;
  if (decision) {
    const report = data[0] as unknown as {
      title: string | null;
      user_id: string | null;
      reporter: { full_name: string | null; preferred_language: string | null } | null;
    };
    if (!report.user_id) {
      // No filer, nobody to tell. Not an error worth a banner — but not a silent success either.
      console.error(`[portal] ärende ${id} has no user_id; ${okCode} announced to nobody`);
      code = `${okCode}-utan-avisering`;
    } else {
      const { error: announceError } = await announceReportDecision(supabase, {
        decision,
        reportId: id,
        reportTitle: report.title,
        reporterId: report.user_id,
        reporterName: report.reporter?.full_name ?? null,
        reporterLanguage: report.reporter?.preferred_language ?? null,
        adminId: user.id,
        adminName: user.fullName,
      });
      if (announceError) {
        console.error(`[portal] ${okCode} but the filer was not told:`, announceError);
        code = `${okCode}-utan-avisering`;
      }
    }
  }

  // Both the thread and the inbox change when a decision is announced.
  revalidatePath("/chattar");
  succeed(detailPath, code);
}

export async function takeReport(form: FormData) {
  return transition(
    form,
    { status: "ongoing", admin_accepted_at: new Date().toISOString() },
    "arende-overtaget",
    "accept",
  );
}

export async function resolveReport(form: FormData) {
  return transition(
    form,
    { status: "resolved", resolved_at: new Date().toISOString() },
    "arende-lost",
    "complete",
  );
}

export async function putDownReport(form: FormData) {
  return transition(
    form,
    { status: "put_down", resolved_at: new Date().toISOString() },
    "arende-avskrivet",
    "deny",
  );
}

/**
 * No `decision`, and that is not an omission: the app has no reopen, so there is no canned message
 * to match. See `lib/portal/report-chat.ts`.
 */
export async function reopenReport(form: FormData) {
  return transition(form, { status: "ongoing", resolved_at: null }, "arende-aterupptaget");
}
