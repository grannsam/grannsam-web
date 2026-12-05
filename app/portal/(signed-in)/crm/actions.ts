"use server";

import { revalidatePath } from "next/cache";
import { Resend } from "resend";
import { requirePortalUser } from "@/lib/portal/session";
import { isPortalDevBypass } from "@/lib/portal/dev-bypass";
import { portalSupabase } from "@/lib/portal/supabase";
import { failWith, succeed } from "@/lib/portal/feedback";
import { replaceTemplate } from "@/lib/portal/crm";
import { renderCrmEmailBody } from "@/lib/portal/crm-email";

const LIST = "/crm";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface AccountRow {
  id: string;
  name: string;
  city: string | null;
  website: string | null;
  status: string;
  outreach_count: number;
  do_not_market: boolean;
}

interface ContactRow {
  id: string;
  account_id: string;
  email: string;
  name: string | null;
  is_primary: boolean;
  email_status: string;
}

interface TemplateRow {
  id: string;
  slug: string;
  name: string;
  subject_template: string;
  body_template: string;
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function ids(form: FormData, key: string): string[] {
  return form
    .getAll(key)
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => UUID.test(value));
}

function bodyPreview(body: string): string {
  const oneLine = body
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return oneLine.length > 180 ? `${oneLine.slice(0, 179)}…` : oneLine;
}

export async function sendCrmEmails(form: FormData) {
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) return failWith(LIST, "ej-behorig");
  if (isPortalDevBypass()) return failWith(LIST, "crm-mail-ej-konfigurerad");

  const templateId = text(form, "template");
  const accountIds = ids(form, "account");

  if (!UUID.test(templateId) || accountIds.length === 0) {
    return failWith(LIST, "ogiltig");
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.CRM_FROM_EMAIL?.trim() || process.env.CONTACT_FROM_EMAIL?.trim();
  const replyTo = process.env.CRM_REPLY_TO_EMAIL?.trim() || process.env.CONTACT_TO_EMAIL?.trim();

  if (!apiKey || !from || !replyTo) {
    return failWith(LIST, "crm-mail-ej-konfigurerad");
  }

  const supabase = await portalSupabase();
  const [templateResult, accountsResult, contactsResult] = await Promise.all([
    supabase
      .from("crm_email_templates")
      .select("id, slug, name, subject_template, body_template")
      .eq("id", templateId)
      .eq("is_active", true)
      .single(),
    supabase
      .from("crm_accounts")
      .select("id, name, city, website, status, outreach_count, do_not_market")
      .in("id", accountIds),
    supabase
      .from("crm_contacts")
      .select("id, account_id, email, name, is_primary, email_status")
      .in("account_id", accountIds)
      .eq("email_status", "active")
      .eq("is_primary", true)
      .order("is_primary", { ascending: false }),
  ]);

  if (templateResult.error || !templateResult.data) {
    return failWith(LIST, "saknas", templateResult.error);
  }
  if (accountsResult.error) return failWith(LIST, "fel", accountsResult.error);
  if (contactsResult.error) return failWith(LIST, "fel", contactsResult.error);

  const template = templateResult.data as TemplateRow;
  const accounts = (accountsResult.data ?? []) as AccountRow[];
  const contacts = (contactsResult.data ?? []) as ContactRow[];

  const contactsByAccount = new Map<string, ContactRow>();
  for (const contact of contacts) {
    if (!contactsByAccount.has(contact.account_id)) contactsByAccount.set(contact.account_id, contact);
  }

  const resend = new Resend(apiKey);
  const delivered: string[] = [];
  let failures = 0;

  for (const account of accounts) {
    if (account.do_not_market) {
      failures += 1;
      continue;
    }
    const contact = contactsByAccount.get(account.id);
    if (!contact) {
      failures += 1;
      continue;
    }

    const values = {
      brf_name: account.name,
      city: account.city,
      website: account.website,
      reply_to: replyTo,
      city_phrase: account.city ? ` i ${account.city}` : "",
    };
    const subject = replaceTemplate(template.subject_template, values);
    const { html, text } = renderCrmEmailBody({
      slug: template.slug,
      bodyTemplate: template.body_template,
      values,
    });

    const unsubscribeUrl =
      `mailto:${replyTo}?subject=${encodeURIComponent("Avregistrera från Grannsam")}`;

    const { data, error } = await resend.emails.send({
      from,
      to: [contact.email],
      replyTo,
      subject,
      ...(html ? { html, text } : { text }),
      headers: {
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
      },
    });

    if (error || !data?.id) {
      console.error("[portal] crm email send failed:", { accountId: account.id, error });
      failures += 1;
      continue;
    }

    const now = new Date().toISOString();
    const nextCount = (account.outreach_count ?? 0) + 1;
    const nextStatus = account.status === "not_contacted" ? "contacted" : account.status;

    const [{ error: eventError }, { error: accountError }, { error: contactError }] = await Promise.all([
      supabase.from("crm_outreach_events").insert({
        account_id: account.id,
        contact_id: contact.id,
        template_id: template.id,
        event_type: "email_sent",
        channel: "email",
        message_id: data.id,
        subject,
        body_preview: bodyPreview(html ?? text),
        delivery_status: "sent",
        payload: {
          provider: "resend",
          template_name: template.name,
          template_slug: template.slug,
          format: html ? "html" : "text",
          recipient: contact.email,
        },
        created_by: user.id,
        occurred_at: now,
      }),
      supabase
        .from("crm_accounts")
        .update({
          status: nextStatus,
          first_contacted_at: account.outreach_count === 0 ? now : undefined,
          last_outreach_at: now,
          outreach_count: nextCount,
        })
        .eq("id", account.id),
      supabase
        .from("crm_contacts")
        .update({ last_contacted_at: now } as never)
        .eq("id", contact.id),
    ]);

    if (eventError || accountError || contactError) {
      console.error("[portal] crm persistence failed after send:", {
        accountId: account.id,
        eventError,
        accountError,
        contactError,
      });
      failures += 1;
      continue;
    }

    delivered.push(account.id);
  }

  revalidatePath(LIST);
  for (const id of delivered) revalidatePath(`${LIST}/${id}`);

  if (delivered.length === 0) return failWith(LIST, "crm-utskick-misslyckades");
  succeed(LIST, failures > 0 ? "crm-utskick-delvis" : "crm-utskick-skickat");
}
