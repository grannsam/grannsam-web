/**
 * The CRM's vocabulary, in one place.
 *
 * `supabase/migrations/20261205002000_portal_crm_mvp.sql` in the app repo (PR #346) created
 * `crm_accounts`, `crm_contacts`, `crm_email_templates` and `crm_outreach_events`, all four
 * superadmin-only via `auth_user_is_super_admin()`, and its header says the tables are "consumed by
 * grannsam-web /crm" — this is that consumer.
 *
 * Every status string below is checked by a CHECK constraint in that migration, so a value not
 * listed here is a 23514 from Postgres rather than a silently wrong row. They live here, once,
 * because the list page, the detail page and the actions all need the same labels and the same
 * mapping, and three copies of a status table is how a pipeline ends up disagreeing with itself.
 */

/** `crm_accounts.status` — the whole CHECK list, in pipeline order. */
export const ACCOUNT_STATUSES = [
  "not_contacted",
  "contacted",
  "replied",
  "interested",
  "not_now",
  "not_interested",
  "bounced",
  "opted_out",
] as const;

export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/**
 * Tones follow the badge scale the rest of the portal uses: `solid` is the rarest and strongest
 * thing on a page, so it is spent on the one status that means "act on this today"; amber means
 * someone is waiting; red means the door is closed; grey means nothing has happened.
 */
export const ACCOUNT_STATUS: Record<
  AccountStatus,
  { label: string; tone: string; needsYou: boolean }
> = {
  not_contacted: { label: "Inte kontaktad", tone: "grey", needsYou: false },
  contacted: { label: "Kontaktad", tone: "green", needsYou: false },
  replied: { label: "Har svarat", tone: "amber", needsYou: true },
  interested: { label: "Intresserad", tone: "solid", needsYou: true },
  not_now: { label: "Inte nu", tone: "pin", needsYou: false },
  not_interested: { label: "Inte intresserad", tone: "grey", needsYou: false },
  bounced: { label: "Studsade", tone: "red", needsYou: false },
  opted_out: { label: "Avregistrerad", tone: "red", needsYou: false },
};

export function statusOf(value: string | null | undefined) {
  return ACCOUNT_STATUS[(value ?? "not_contacted") as AccountStatus] ?? ACCOUNT_STATUS.not_contacted;
}

/** `crm_accounts.last_reply_outcome` — also a CHECK list. */
export const REPLY_OUTCOMES = [
  "interested",
  "not_now",
  "not_interested",
  "wrong_person",
  "opt_out",
  "bounce",
  "out_of_office",
] as const;

export type ReplyOutcome = (typeof REPLY_OUTCOMES)[number];

/**
 * What an answer means, and what it does to the account.
 *
 * `status` is where the account lands; `null` means leave it alone. `human` is whether a person
 * actually wrote back — which is NOT the same as "something arrived". A bounce is a mail server and
 * an out-of-office is a robot, so neither sets `has_replied` or `last_reply_at`; marking them as
 * replies would quietly inflate every reply-rate number the pipeline is for. `event` picks the
 * `crm_outreach_events.event_type`, which has its own CHECK list with dedicated `bounce` and
 * `opt_out` kinds — the timeline should say what happened, not just "reply_received".
 */
export const REPLY_OUTCOME: Record<
  ReplyOutcome,
  { label: string; hint: string; status: AccountStatus | null; human: boolean; event: string }
> = {
  interested: {
    label: "Intresserad",
    hint: "Vill veta mer, boka demo eller komma igång.",
    status: "interested",
    human: true,
    event: "reply_received",
  },
  not_now: {
    label: "Inte nu",
    hint: "Positiva men inte just nu — hör av dig senare.",
    status: "not_now",
    human: true,
    event: "reply_received",
  },
  not_interested: {
    label: "Inte intresserad",
    hint: "Tackar nej.",
    status: "not_interested",
    human: true,
    event: "reply_received",
  },
  wrong_person: {
    label: "Fel person",
    hint: "Svarade men är inte rätt mottagare — leta upp styrelsen.",
    status: "replied",
    human: true,
    event: "reply_received",
  },
  opt_out: {
    label: "Vill inte bli kontaktad",
    hint: "Ber oss sluta. Spärrar både adressen och föreningen för utskick.",
    status: "opted_out",
    human: true,
    event: "opt_out",
  },
  bounce: {
    label: "Studsade",
    hint: "Adressen gick inte fram. Räknas inte som ett svar.",
    status: "bounced",
    human: false,
    event: "bounce",
  },
  out_of_office: {
    label: "Autosvar",
    hint: "Frånvaromeddelande. Räknas inte som ett svar och ändrar ingen status.",
    status: null,
    human: false,
    event: "reply_received",
  },
};

/** `crm_contacts.email_status` — CHECK list again. Only `active` is written to. */
export const CONTACT_STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: "Aktiv", tone: "green" },
  bounced: { label: "Studsade", tone: "red" },
  opted_out: { label: "Avregistrerad", tone: "red" },
  invalid: { label: "Ogiltig", tone: "grey" },
};

/** `crm_accounts.verification_status`. `confirmed` is the default and gets no badge. */
export const VERIFICATION: Record<string, { label: string; tone: string }> = {
  confirmed: { label: "Bekräftad", tone: "green" },
  probable: { label: "Trolig", tone: "amber" },
  excluded: { label: "Utesluten", tone: "grey" },
};

/** `crm_outreach_events.event_type`, for the timeline. */
export const EVENT_KIND: Record<string, { label: string; icon: string; tone: string }> = {
  email_sent: { label: "Mejl skickat", icon: "send", tone: "green" },
  reply_received: { label: "Svar", icon: "inbox", tone: "amber" },
  reply_classified: { label: "Svar bedömt", icon: "flag", tone: "grey" },
  bounce: { label: "Studsade", icon: "cross", tone: "red" },
  opt_out: { label: "Avregistrering", icon: "ban", tone: "red" },
  status_changed: { label: "Status ändrad", icon: "refresh", tone: "grey" },
};

/**
 * The reply address put into `{{reply_to}}`.
 *
 * `info@grannsam.nu` is the address the app and the marketing site already publish, so it is the
 * default rather than something new invented here. Overridable because a campaign may want its own
 * inbox, and because nothing good comes of a hard-coded address in a template renderer.
 */
export const CRM_REPLY_TO = process.env.CRM_REPLY_TO || "info@grannsam.nu";

export interface TemplateContext {
  name: string;
  city?: string | null;
}

/**
 * Fill a template's placeholders.
 *
 * An unknown placeholder is left standing as `{{whatever}}` rather than replaced with an empty
 * string. A hole you can see gets fixed before the mail goes out; a hole that renders as nothing
 * ships a sentence with a gap in it to a real board.
 *
 * `city_phrase` carries its own leading space because the seeded template writes
 * `{{brf_name}}{{city_phrase}}` with no space between them.
 */
export function renderTemplate(template: string, account: TemplateContext): string {
  const values: Record<string, string> = {
    brf_name: account.name,
    city_phrase: account.city ? ` i ${account.city}` : "",
    city: account.city ?? "",
    reply_to: CRM_REPLY_TO,
  };
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (whole, key: string) =>
    key.toLowerCase() in values ? values[key.toLowerCase()] : whole,
  );
}

/** The placeholders left unfilled after a render, so a page can refuse to pretend it is ready. */
export function unresolvedPlaceholders(text: string): string[] {
  return [...new Set((text.match(/\{\{\s*[a-z_]+\s*\}\}/gi) ?? []).map((m) => m.trim()))];
}

/** Every placeholder the renderer understands, for the template editor's help text. */
export const PLACEHOLDERS = ["{{brf_name}}", "{{city}}", "{{city_phrase}}", "{{reply_to}}"];

/**
 * May we email this account at all?
 *
 * Three independent reasons not to, and all three have to be checked in the same place or the one
 * that gets forgotten is the one that sends a cold mail to a förening that asked us to stop:
 * `email_opt_out` (they asked), `do_not_market` (we decided — the import flagged 14 of the first 37
 * this way, for reasons from "no usable address" to "never been trading") and having no contact
 * whose `email_status` is `active`.
 */
export function outreachBlock(
  account: { email_opt_out: boolean | null; do_not_market: boolean | null; do_not_market_reason: string | null },
  activeContacts: number,
): string | null {
  if (account.email_opt_out) return "Föreningen har avregistrerat sig från utskick.";
  if (account.do_not_market) {
    return account.do_not_market_reason
      ? `Markerad som "ej utskick": ${account.do_not_market_reason}`
      : 'Markerad som "ej utskick".';
  }
  if (activeContacts === 0) return "Ingen aktiv e-postadress att skicka till.";
  return null;
}

/** A `mailto:` for the rendered mail. The body is short enough to survive the URL. */
export function mailtoFor(to: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
