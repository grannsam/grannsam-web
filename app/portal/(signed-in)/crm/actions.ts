"use server";

/**
 * CRM mutations. Superadmin-only, like everything under /crm.
 *
 * The RLS policies on all four `crm_*` tables are `using (auth_user_is_super_admin())`, so a BRF
 * admin who reached one of these actions is refused by Postgres. The `isSuperAdmin` checks below
 * exist so they are refused with a sentence instead of a 42501.
 *
 * TWO THINGS THE SCHEMA DOES NOT DO FOR US, both handled here rather than left to drift:
 *
 * 1. `crm_accounts.outreach_count` has no trigger maintaining it. Incrementing it with a read, an
 *    add and a write would race, so it is instead SET to the number of `email_sent` events the
 *    account has — the events table is append-only and is the truth. Two people recording sends at
 *    the same time therefore converge on the right number instead of losing one.
 * 2. `crm_contacts_one_primary_per_account` is a unique partial index, so there is no upsert that
 *    moves the flag. Clearing the old primary has to happen BEFORE setting the new one; the other
 *    order is a guaranteed 23505. PostgREST gives us no transaction, so the failure mode is an
 *    account briefly with no primary — visible, harmless and fixed by clicking again, unlike the
 *    alternative, which is an error with the old primary still set and the user believing it moved.
 */
import { revalidatePath } from "next/cache";
import { Resend } from "resend";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { failWith, succeed } from "@/lib/portal/feedback";
import {
  ACCOUNT_STATUSES,
  CONTACT_STATUS,
  CRM_REPLY_TO,
  REPLY_OUTCOME,
  outreachBlock,
  type AccountStatus,
  type ReplyOutcome,
} from "@/lib/portal/crm";
import { FIRST_OUTREACH_SUBJECT, FIRST_OUTREACH_TEXT, firstOutreachHtml } from "@/lib/portal/crm-email";

const LIST = "/crm";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Deliberately loose: the job is to catch a typo, not to adjudicate RFC 5322. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function detail(id: string): string {
  return `${LIST}/${id}`;
}

/** Super-admin or nothing, with the account id validated, since every action needs both. */
async function gate(form: FormData, idKey = "id") {
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) return { fail: failWith(LIST, "ej-behorig") } as never;
  const id = text(form, idKey);
  if (!UUID.test(id)) return { fail: failWith(LIST, "saknas") } as never;
  return { user, id, supabase: await portalSupabase() };
}

/** 42501 is an RLS refusal and must read as one; anything else is "fel" plus a server-side log. */
function dbFail(path: string, error: unknown): never {
  const code = (error as { code?: string })?.code;
  return failWith(path, code === "42501" ? "ej-behorig" : "fel", error);
}

// ── Accounts ───────────────────────────────────────────────────────────────

export async function createAccount(form: FormData) {
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) return failWith(LIST, "ej-behorig");

  const name = text(form, "name");
  if (!name) return failWith(LIST, "ogiltig");
  const email = text(form, "email");
  if (email && !EMAIL.test(email)) return failWith(LIST, "ogiltig-epost");

  const supabase = await portalSupabase();
  const { data, error } = await supabase
    .from("crm_accounts")
    .insert({
      name,
      org_number: text(form, "org_number") || null,
      city: text(form, "city") || null,
      postcode: text(form, "postcode") || null,
      website: text(form, "website") || null,
      notes: text(form, "notes") || null,
      source: "portal_manual",
    })
    .select("id")
    .single();

  if (error) {
    // The only unique index on crm_accounts is org_number — say which field, not "fel".
    if ((error as { code?: string }).code === "23505") return failWith(LIST, "orgnr-finns");
    return dbFail(LIST, error);
  }

  if (email) {
    const { error: contactError } = await supabase
      .from("crm_contacts")
      .insert({ account_id: data.id, email, is_primary: true, role: text(form, "role") || null });
    // The account exists either way; losing the address is worth a different message, not a
    // rollback we cannot perform.
    if (contactError) {
      console.error("[portal] account created but its contact was not:", contactError);
      return failWith(detail(data.id), "kontakt-ej-sparad");
    }
  }

  revalidatePath(LIST);
  succeed(detail(data.id), "crm-konto-skapat");
}

export async function updateAccount(form: FormData) {
  const { id, supabase } = await gate(form);
  const name = text(form, "name");
  if (!name) return failWith(detail(id), "ogiltig");

  const { data, error } = await supabase
    .from("crm_accounts")
    .update({
      name,
      org_number: text(form, "org_number") || null,
      city: text(form, "city") || null,
      postcode: text(form, "postcode") || null,
      website: text(form, "website") || null,
    })
    .eq("id", id)
    .select("id");

  if (error) {
    if ((error as { code?: string }).code === "23505") return failWith(detail(id), "orgnr-finns");
    return dbFail(detail(id), error);
  }
  if (!data || data.length === 0) return failWith(LIST, "saknas");

  revalidatePath(detail(id));
  succeed(detail(id), "crm-konto-uppdaterat");
}

export async function saveNotes(form: FormData) {
  const { id, supabase } = await gate(form);
  const { error } = await supabase
    .from("crm_accounts")
    .update({ notes: text(form, "notes") || null })
    .eq("id", id);
  if (error) return dbFail(detail(id), error);
  revalidatePath(detail(id));
  succeed(detail(id), "crm-anteckning-sparad");
}

export async function setAccountStatus(form: FormData) {
  const { user, id, supabase } = await gate(form);
  const status = text(form, "status") as AccountStatus;
  if (!ACCOUNT_STATUSES.includes(status)) return failWith(detail(id), "ogiltig");

  const { data: before, error: readError } = await supabase
    .from("crm_accounts")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (readError) return dbFail(detail(id), readError);
  if (!before) return failWith(LIST, "saknas");
  if (before.status === status) return succeed(detail(id), "crm-status-oforandrad");

  const { error } = await supabase.from("crm_accounts").update({ status }).eq("id", id);
  if (error) return dbFail(detail(id), error);

  // The timeline is what explains a pipeline a month later, so a status moved by hand is logged
  // with where it came from — otherwise "Inte intresserad" has no story behind it.
  const { error: eventError } = await supabase.from("crm_outreach_events").insert({
    account_id: id,
    event_type: "status_changed",
    payload: { from: before.status, to: status, by: "portal" },
    created_by: user.id,
  });
  if (eventError) console.error("[portal] status changed but not logged:", eventError);

  revalidatePath(detail(id));
  succeed(detail(id), "crm-status-andrad");
}

export async function setDoNotMarket(form: FormData) {
  const { id, supabase } = await gate(form);
  const on = text(form, "value") === "true";
  const reason = text(form, "reason");
  // Excluding a förening without saying why is how a list of exclusions becomes unreviewable.
  if (on && !reason) return failWith(detail(id), "skal-saknas");

  const { error } = await supabase
    .from("crm_accounts")
    .update({ do_not_market: on, do_not_market_reason: on ? reason : null })
    .eq("id", id);
  if (error) return dbFail(detail(id), error);

  revalidatePath(detail(id));
  succeed(detail(id), on ? "crm-ej-utskick" : "crm-utskick-tillatet");
}

// ── Contacts ───────────────────────────────────────────────────────────────

export async function addContact(form: FormData) {
  const { id, supabase } = await gate(form, "account_id");
  const email = text(form, "email");
  if (!EMAIL.test(email)) return failWith(detail(id), "ogiltig-epost");
  const primary = form.get("is_primary") === "on";

  if (primary) {
    const { error } = await supabase
      .from("crm_contacts")
      .update({ is_primary: false })
      .eq("account_id", id)
      .eq("is_primary", true);
    if (error) return dbFail(detail(id), error);
  }

  const { error } = await supabase.from("crm_contacts").insert({
    account_id: id,
    email,
    name: text(form, "name") || null,
    role: text(form, "role") || null,
    is_primary: primary,
  });

  if (error) {
    // crm_contacts_account_email_key is on (account_id, lower(email)).
    if ((error as { code?: string }).code === "23505") return failWith(detail(id), "epost-finns");
    return dbFail(detail(id), error);
  }

  revalidatePath(detail(id));
  succeed(detail(id), "crm-kontakt-tillagd");
}

export async function makeContactPrimary(form: FormData) {
  const { id, supabase } = await gate(form, "account_id");
  const contactId = text(form, "contact_id");
  if (!UUID.test(contactId)) return failWith(detail(id), "saknas");

  // Clear first, then set — see the file header for why this order is not optional.
  const { error: clearError } = await supabase
    .from("crm_contacts")
    .update({ is_primary: false })
    .eq("account_id", id)
    .eq("is_primary", true);
  if (clearError) return dbFail(detail(id), clearError);

  const { error } = await supabase
    .from("crm_contacts")
    .update({ is_primary: true })
    .eq("id", contactId)
    .eq("account_id", id);
  if (error) return dbFail(detail(id), error);

  revalidatePath(detail(id));
  succeed(detail(id), "crm-primar-kontakt");
}

export async function setContactStatus(form: FormData) {
  const { id, supabase } = await gate(form, "account_id");
  const contactId = text(form, "contact_id");
  const status = text(form, "email_status");
  if (!UUID.test(contactId)) return failWith(detail(id), "saknas");
  if (!(status in CONTACT_STATUS)) return failWith(detail(id), "ogiltig");

  const { error } = await supabase
    .from("crm_contacts")
    .update({ email_status: status })
    .eq("id", contactId)
    .eq("account_id", id);
  if (error) return dbFail(detail(id), error);

  revalidatePath(detail(id));
  succeed(detail(id), status === "active" ? "crm-kontakt-aktiv" : "crm-kontakt-sparrad");
}

export async function deleteContact(form: FormData) {
  const { id, supabase } = await gate(form, "account_id");
  const contactId = text(form, "contact_id");
  if (!UUID.test(contactId)) return failWith(detail(id), "saknas");

  const { error } = await supabase
    .from("crm_contacts")
    .delete()
    .eq("id", contactId)
    .eq("account_id", id);
  if (error) return dbFail(detail(id), error);

  revalidatePath(detail(id));
  succeed(detail(id), "crm-kontakt-borttagen");
}

// ── Outreach ───────────────────────────────────────────────────────────────

interface SendAccount {
  id: string;
  status: string | null;
  first_contacted_at: string | null;
  email_opt_out: boolean | null;
  do_not_market: boolean | null;
  do_not_market_reason: string | null;
}

interface SendContact {
  id: string;
  account_id: string;
  email: string;
  is_primary: boolean;
  email_status: string;
}

/**
 * `grannsam.nu` is verified in Resend. `send.grannsam.nu` is not, and the contact form's
 * `CONTACT_FROM_EMAIL` uses it (`kontakt@send.grannsam.nu`). Inheriting that address makes every
 * CRM send a 403, so CRM sends from `info@grannsam.nu` unless `CRM_FROM_EMAIL` names another
 * address on the verified domain.
 */
const CRM_FROM = "Grannsam <info@grannsam.nu>";

function crmFrom(): string {
  const configured = process.env.CRM_FROM_EMAIL?.trim();
  if (configured && !/send\.grannsam\.nu/i.test(configured)) return configured;
  return CRM_FROM;
}

function mailConfig(): { apiKey: string; from: string; replyTo: string } | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = crmFrom();
  const replyTo =
    process.env.CRM_REPLY_TO_EMAIL?.trim() || process.env.CRM_REPLY_TO?.trim() || process.env.CONTACT_TO_EMAIL?.trim() || CRM_REPLY_TO;
  if (!apiKey || !from || !replyTo) return null;
  return { apiKey, from, replyTo };
}

function resendMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "";
}

function sendFailedCode(error: unknown): "crm-avsandare-ej-verifierad" | "crm-utskick-misslyckades" {
  return /domain not verified/i.test(resendMessage(error)) ? "crm-avsandare-ej-verifierad" : "crm-utskick-misslyckades";
}

function ids(form: FormData, key: string): string[] {
  return form
    .getAll(key)
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => UUID.test(value));
}

/** Log a send only after Resend has accepted it, then set outreach_count from the event rows. */
async function stampSent(
  supabase: Awaited<ReturnType<typeof portalSupabase>>,
  userId: string,
  account: SendAccount,
  contactId: string,
  subject: string,
  preview: string,
  messageId: string,
): Promise<boolean> {
  const now = new Date().toISOString();
  const { error } = await supabase.from("crm_outreach_events").insert({
    account_id: account.id,
    contact_id: contactId,
    event_type: "email_sent",
    channel: "email",
    message_id: messageId,
    subject,
    body_preview: preview.slice(0, 500),
    delivery_status: "sent",
    occurred_at: now,
    payload: { provider: "resend" },
    created_by: userId,
  });
  if (error) {
    console.error("[portal] resend accepted the mail but the event was not stored:", error);
    return false;
  }

  const { count } = await supabase
    .from("crm_outreach_events")
    .select("id", { count: "exact", head: true })
    .eq("account_id", account.id)
    .eq("event_type", "email_sent");

  const { error: accountError } = await supabase
    .from("crm_accounts")
    .update({
      status: account.status === "not_contacted" ? "contacted" : account.status,
      outreach_count: count ?? 1,
      last_outreach_at: now,
      first_contacted_at: account.first_contacted_at ?? now,
    })
    .eq("id", account.id);
  if (accountError) console.error("[portal] send logged but account not stamped:", accountError);

  const { error: contactError } = await supabase
    .from("crm_contacts")
    .update({ last_contacted_at: now })
    .eq("id", contactId);
  if (contactError) console.error("[portal] send logged but contact not stamped:", contactError);
  return true;
}

/**
 * Send the designed first-outreach mail. A row is written only when Resend returns an id.
 * Accounts that `outreachBlock` refuses are skipped and never logged as sent.
 */
export async function sendFirstOutreach(form: FormData) {
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) return failWith(LIST, "ej-behorig");

  const accountIds = ids(form, "account");
  const back = text(form, "return") === "detail" && accountIds.length === 1 ? detail(accountIds[0]) : `${LIST}?vy=att-kontakta`;
  if (accountIds.length === 0) return failWith(back, "ogiltig");

  const config = mailConfig();
  if (!config) return failWith(back, "crm-mail-ej-konfigurerad");

  const supabase = await portalSupabase();
  const [{ data: accountRows, error: accountError }, { data: contactRows, error: contactError }] = await Promise.all([
    supabase
      .from("crm_accounts")
      .select("id, status, first_contacted_at, email_opt_out, do_not_market, do_not_market_reason")
      .in("id", accountIds),
    supabase
      .from("crm_contacts")
      .select("id, account_id, email, is_primary, email_status")
      .in("account_id", accountIds)
      .eq("email_status", "active"),
  ]);
  if (accountError) return dbFail(back, accountError);
  if (contactError) return dbFail(back, contactError);

  const accounts = (accountRows ?? []) as SendAccount[];
  const contacts = (contactRows ?? []) as SendContact[];
  const html = firstOutreachHtml();
  const resend = new Resend(config.apiKey);
  let delivered = 0;
  let skipped = 0;
  let failure: "crm-avsandare-ej-verifierad" | "crm-utskick-misslyckades" | null = null;

  for (const account of accounts) {
    const active = contacts.filter((contact) => contact.account_id === account.id);
    if (outreachBlock(account, active.length)) {
      skipped += 1;
      continue;
    }
    const contact = active.find((row) => row.is_primary) ?? active[0];
    if (!contact) {
      skipped += 1;
      continue;
    }
    const { data, error } = await resend.emails.send({
      from: config.from,
      to: [contact.email],
      replyTo: config.replyTo,
      subject: FIRST_OUTREACH_SUBJECT,
      text: FIRST_OUTREACH_TEXT,
      html,
    });
    if (error || !data?.id) {
      console.error("[portal] first outreach send failed:", { accountId: account.id, error });
      failure = sendFailedCode(error);
      skipped += 1;
      if (failure === "crm-avsandare-ej-verifierad") break;
      continue;
    }
    const logged = await stampSent(
      supabase,
      user.id,
      account,
      contact.id,
      FIRST_OUTREACH_SUBJECT,
      FIRST_OUTREACH_TEXT,
      data.id,
    );
    if (logged) delivered += 1;
    else skipped += 1;
  }

  revalidatePath(LIST);
  if (accountIds.length === 1) revalidatePath(detail(accountIds[0]));
  if (delivered === 0) return failWith(back, failure ?? "crm-utskick-misslyckades");
  succeed(back, skipped > 0 ? "crm-utskick-delvis" : "crm-utskick-skickat");
}

/** A one-off mail typed on the detail page. Same rule: log only after Resend accepts it. */
export async function sendCustomEmail(form: FormData) {
  const { user, id, supabase } = await gate(form, "account_id");
  const contactId = text(form, "contact_id");
  const subject = text(form, "subject");
  const body = text(form, "body");
  if (!UUID.test(contactId) || !subject || !body) return failWith(detail(id), "ogiltig");

  const config = mailConfig();
  if (!config) return failWith(detail(id), "crm-mail-ej-konfigurerad");

  const [{ data: account, error: accountError }, { data: contact, error: contactError }, { count: activeCount }] =
    await Promise.all([
      supabase
        .from("crm_accounts")
        .select("id, status, first_contacted_at, email_opt_out, do_not_market, do_not_market_reason")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("crm_contacts")
        .select("id, email, email_status")
        .eq("id", contactId)
        .eq("account_id", id)
        .maybeSingle(),
      supabase
        .from("crm_contacts")
        .select("id", { count: "exact", head: true })
        .eq("account_id", id)
        .eq("email_status", "active"),
    ]);
  if (accountError) return dbFail(detail(id), accountError);
  if (contactError) return dbFail(detail(id), contactError);
  if (!account || !contact || contact.email_status !== "active") return failWith(detail(id), "ogiltig");
  if (outreachBlock(account, activeCount ?? 0)) return failWith(detail(id), "utskick-sparrat");

  const resend = new Resend(config.apiKey);
  const { data, error } = await resend.emails.send({
    from: config.from,
    to: [contact.email],
    replyTo: config.replyTo,
    subject,
    text: body,
  });
  if (error || !data?.id) {
    console.error("[portal] custom crm email failed:", error);
    return failWith(detail(id), sendFailedCode(error), error);
  }

  const logged = await stampSent(supabase, user.id, account, contact.id, subject, body, data.id);
  revalidatePath(detail(id));
  revalidatePath(LIST);
  if (!logged) return failWith(detail(id), "fel");
  succeed(detail(id), "crm-utskick-skickat");
}

/**
 * Record a mail that already left through someone's own client. This does not send anything.
 */
export async function recordOutreach(form: FormData) {
  const { user, id, supabase } = await gate(form, "account_id");
  const contactId = text(form, "contact_id");
  const subject = text(form, "subject");
  const body = text(form, "body");
  if (!UUID.test(contactId) || !subject || !body) return failWith(detail(id), "ogiltig");

  const { data: account, error: readError } = await supabase
    .from("crm_accounts")
    .select("status, first_contacted_at, email_opt_out, do_not_market")
    .eq("id", id)
    .maybeSingle();
  if (readError) return dbFail(detail(id), readError);
  if (!account) return failWith(LIST, "saknas");
  // The page hides the form in these cases; this is the same rule enforced where it cannot be
  // skipped by an old tab or a resubmitted form.
  if (account.email_opt_out || account.do_not_market) return failWith(detail(id), "utskick-sparrat");

  const now = new Date().toISOString();
  const { error } = await supabase.from("crm_outreach_events").insert({
    account_id: id,
    contact_id: contactId,
    event_type: "email_sent",
    channel: "email",
    subject,
    body_preview: body.slice(0, 500),
    delivery_status: "sent",
    occurred_at: now,
    created_by: user.id,
  });
  if (error) return dbFail(detail(id), error);

  // Count, don't increment: the events are the truth. See the file header.
  const { count } = await supabase
    .from("crm_outreach_events")
    .select("id", { count: "exact", head: true })
    .eq("account_id", id)
    .eq("event_type", "email_sent");

  const { error: accountError } = await supabase
    .from("crm_accounts")
    .update({
      // Only forward: an account that already replied must not fall back to "Kontaktad" because a
      // second mail went out.
      status: account.status === "not_contacted" ? "contacted" : account.status,
      outreach_count: count ?? 1,
      last_outreach_at: now,
      first_contacted_at: account.first_contacted_at ?? now,
    })
    .eq("id", id);
  if (accountError) return dbFail(detail(id), accountError);

  const { error: contactError } = await supabase
    .from("crm_contacts")
    .update({ last_contacted_at: now })
    .eq("id", contactId);
  if (contactError) console.error("[portal] outreach recorded but contact not stamped:", contactError);

  revalidatePath(detail(id));
  revalidatePath(LIST);
  succeed(detail(id), "crm-utskick-registrerat");
}

/**
 * Log what came back.
 *
 * A bounce and an out-of-office are not replies — `REPLY_OUTCOME[...].human` says so — and so they
 * leave `has_replied` and `last_reply_at` alone. Treating them as replies would quietly inflate
 * every reply rate this pipeline exists to measure.
 */
export async function logReply(form: FormData) {
  const { user, id, supabase } = await gate(form, "account_id");
  const outcome = text(form, "outcome") as ReplyOutcome;
  const rule = REPLY_OUTCOME[outcome];
  if (!rule) return failWith(detail(id), "ogiltig");
  const contactId = text(form, "contact_id");
  const note = text(form, "note");
  const now = new Date().toISOString();

  const { error } = await supabase.from("crm_outreach_events").insert({
    account_id: id,
    contact_id: UUID.test(contactId) ? contactId : null,
    event_type: rule.event,
    channel: "email",
    body_preview: note ? note.slice(0, 500) : null,
    delivery_status: outcome === "bounce" ? "bounced" : rule.human ? "replied" : null,
    occurred_at: now,
    payload: { outcome },
    created_by: user.id,
  });
  if (error) return dbFail(detail(id), error);

  const update: Record<string, unknown> = { last_reply_outcome: outcome };
  if (rule.status) update.status = rule.status;
  if (rule.human) {
    update.last_reply_at = now;
    update.has_replied = true;
  }
  if (outcome === "opt_out") update.email_opt_out = true;

  const { error: accountError } = await supabase.from("crm_accounts").update(update).eq("id", id);
  if (accountError) return dbFail(detail(id), accountError);

  // An opt-out or a bounce is about one address, so the address is marked too — otherwise the next
  // campaign offers the same dead or unwelcome contact as a valid choice.
  if (UUID.test(contactId)) {
    const contactUpdate: Record<string, unknown> = {};
    if (outcome === "opt_out") contactUpdate.email_status = "opted_out";
    if (outcome === "bounce") contactUpdate.email_status = "bounced";
    if (rule.human) contactUpdate.last_replied_at = now;
    if (Object.keys(contactUpdate).length > 0) {
      const { error: contactError } = await supabase
        .from("crm_contacts")
        .update(contactUpdate)
        .eq("id", contactId)
        .eq("account_id", id);
      if (contactError) console.error("[portal] reply logged but contact not updated:", contactError);
    }
  }

  revalidatePath(detail(id));
  revalidatePath(LIST);
  succeed(detail(id), "crm-svar-registrerat");
}
