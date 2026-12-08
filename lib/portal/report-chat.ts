/**
 * What the app does to an ärende's support chat when an admin decides something, ported.
 *
 * ## The gap this closes
 *
 * The portal's transitions wrote four columns on `reports` and stopped. The app's
 * ReportedIssueDetail does four more things on take, resolve and put-down:
 *
 *   1. get-or-create the `support` chat for the report
 *   2. add the filer as `participant` and the acting admin as `admin`
 *   3. send a canned message, IN THE FILER'S LANGUAGE, explaining the decision
 *   4. insert a `new_report_message` notification for the filer
 *
 * So closing a case from the portal left the resident with no message, no notification, and — if
 * the case had also been TAKEN from the portal — no support chat at all, which is the thread they
 * would reply in. This is not a missing insert, it is a missing lifecycle, which is why it lives in
 * its own file rather than as a line in the action.
 *
 * ## Reopen is deliberately absent
 *
 * `reopenReport` has no counterpart here because it has none in the app: `reopen` appears nowhere
 * in ReportedIssueDetail. Reopening is a portal-only affordance, so there is no app behaviour to
 * match and nothing to copy. Inventing a message for it would be the portal deciding, alone, what
 * a reopened ärende says to a resident.
 *
 * ## Why the copy is duplicated here
 *
 * These three strings live in the app's `src/i18n/locales/{sv,en}.json` under `admin.*`. The portal
 * has no i18n and cannot import across repos, so they are copied, with the source named. The
 * coupling is real: reword them in the app and this file goes stale, and a resident would get a
 * different explanation depending on which surface closed their case. The strings are short and
 * change rarely, and the alternative — the portal saying nothing, which is today — is worse.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { insertChatMessage } from "./chat-write";
import { notifyReportMessage } from "./notify";

/** The three decisions that say something to the filer. Named as the app names them. */
export type ReportDecision = "accept" | "complete" | "deny";

/** As `profiles.preferred_language` stores it. Anything else resolves to Swedish. */
export type ReportLanguage = "sv" | "en";

/**
 * Copied verbatim from the app repo, `src/i18n/locales/{sv,en}.json`:
 * `admin.acceptMessage`, `admin.putDownMessage`, `admin.completeMessage`, and `admin.resident`
 * for the name fallback. `\n\n` included — these render as two paragraphs in the chat bubble.
 */
const COPY: Record<ReportLanguage, Record<ReportDecision, string> & { resident: string }> = {
  sv: {
    accept: "Hej {{name}}!\n\nJag har läst din rapport och tagit mig an ärendet {{title}}",
    deny:
      "Hej {{name}}!\n\nJag har läst din rapport och beslutat mig för att lägga ner det här " +
      "ärendet. Tveka inte att kontakta oss vid frågor eller funderingar.",
    complete: "Hej igen,\n\nDetta ärende är nu avklarat.",
    resident: "Boende",
  },
  en: {
    accept: "Hi {{name}}!\n\nI've read your report and taken on the issue {{title}}",
    deny:
      "Hi {{name}}!\n\nI've read your report and decided to dismiss this issue. Don't hesitate " +
      "to contact us with any questions or concerns.",
    complete: "Hi again,\n\nThis issue is now resolved.",
    resident: "Resident",
  },
};

/** The filer's language, Swedish for anything unset or unrecognised — as `resolveAppLanguage` does. */
export function reportLanguage(preferred: string | null | undefined): ReportLanguage {
  return preferred === "en" ? "en" : "sv";
}

/**
 * The canned line, with `{{name}}` and `{{title}}` filled in.
 *
 * The name falls back to "Boende"/"Resident" for every decision, including `accept`. The app only
 * falls back on put-down — its accept path passes `report.user.full_name` straight through, so a
 * profile with no name produces "Hej !". Matching that exactly would mean shipping a greeting we
 * know is broken; this is the one place the portal deliberately reads better than the app, and it
 * only shows up in a case the app renders wrong.
 */
export function reportDecisionMessage(
  decision: ReportDecision,
  language: ReportLanguage,
  vars: { name?: string | null; title?: string | null },
): string {
  const copy = COPY[language];
  return copy[decision]
    .replace("{{name}}", vars.name?.trim() || copy.resident)
    .replace("{{title}}", vars.title?.trim() ?? "");
}

export type SupportChatTarget = {
  reportId: string;
  reportTitle: string | null;
  reporterId: string;
  adminId: string;
};

/**
 * The report's support chat, creating it if this is the first thing to happen in it.
 *
 * Mirrors `chatService.getOrCreateChat`, including its 23505 branch: `chats` is unique on
 * (context_type, context_id), so two admins acting at once means one insert loses, and losing means
 * the chat exists — which is a success, not an error.
 */
export async function ensureSupportChat(
  supabase: SupabaseClient,
  target: SupportChatTarget,
): Promise<{ chatId: string | null; error: unknown | null }> {
  const existing = await supabase
    .from("chats")
    .select("id")
    .eq("context_type", "support")
    .eq("context_id", target.reportId)
    .maybeSingle();
  if (existing.data?.id) return { chatId: existing.data.id as string, error: null };
  if (existing.error) return { chatId: null, error: existing.error };

  const created = await supabase
    .from("chats")
    .insert({
      context_type: "support",
      context_id: target.reportId,
      title: target.reportTitle,
      metadata: {},
    })
    .select("id")
    .single();
  if (created.data?.id) return { chatId: created.data.id as string, error: null };

  if ((created.error as { code?: string } | null)?.code === "23505") {
    const retry = await supabase
      .from("chats")
      .select("id")
      .eq("context_type", "support")
      .eq("context_id", target.reportId)
      .maybeSingle();
    if (retry.data?.id) return { chatId: retry.data.id as string, error: null };
    return { chatId: null, error: retry.error ?? created.error };
  }
  return { chatId: null, error: created.error };
}

/**
 * Makes sure both people are in the chat.
 *
 * A duplicate is the normal case on the second and third transition, so 23505 is ignored. Any other
 * failure is reported: without a `chat_participants` row the message INSERT policy refuses, and
 * without the FILER's row they cannot read the thread they are being pointed at.
 */
async function ensureParticipants(
  supabase: SupabaseClient,
  chatId: string,
  target: SupportChatTarget,
): Promise<{ error: unknown | null }> {
  for (const [userId, role] of [
    [target.reporterId, "participant"],
    [target.adminId, "admin"],
  ] as const) {
    const { error } = await supabase
      .from("chat_participants")
      .insert({ chat_id: chatId, user_id: userId, role });
    if (error && (error as { code?: string }).code !== "23505") return { error };
  }
  return { error: null };
}

export type ReportDecisionNotice = SupportChatTarget & {
  decision: ReportDecision;
  /** `profiles.preferred_language` of the filer. */
  reporterLanguage: string | null;
  reporterName: string | null;
  adminName: string | null;
};

/**
 * Tells the filer what was decided: chat, participants, message, notification — in that order,
 * because each step depends on the one before it.
 *
 * Returns the first error. The caller has already written the decision by this point, so a failure
 * here must not look like the transition failed.
 */
export async function announceReportDecision(
  supabase: SupabaseClient,
  notice: ReportDecisionNotice,
): Promise<{ error: unknown | null }> {
  const { chatId, error: chatError } = await ensureSupportChat(supabase, notice);
  if (chatError || !chatId) return { error: chatError ?? new Error("no support chat") };

  const { error: participantError } = await ensureParticipants(supabase, chatId, notice);
  if (participantError) return { error: participantError };

  const message = reportDecisionMessage(
    notice.decision,
    reportLanguage(notice.reporterLanguage),
    { name: notice.reporterName, title: notice.reportTitle },
  );

  const { error: messageError } = await insertChatMessage(supabase, {
    chatId,
    senderId: notice.adminId,
    message,
  });
  if (messageError) return { error: messageError };

  return notifyReportMessage(supabase, {
    chatId,
    recipientId: notice.reporterId,
    senderId: notice.adminId,
    senderName: notice.adminName,
    reportTitle: notice.reportTitle,
    message,
  });
}
