import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { formatDate, formatDateTime } from "@/lib/portal/format";
import {
  ACCOUNT_STATUSES,
  ACCOUNT_STATUS,
  CONTACT_STATUS,
  CRM_REPLY_TO,
  EVENT_KIND,
  REPLY_OUTCOMES,
  REPLY_OUTCOME,
  VERIFICATION,
  mailtoFor,
  outreachBlock,
  renderTemplate,
  statusOf,
  unresolvedPlaceholders,
} from "@/lib/portal/crm";
import { Alert } from "../../Alert";
import { Icon } from "../../Icon";
import { Empty, Section } from "../../Section";
import {
  addContact,
  deleteContact,
  logReply,
  makeContactPrimary,
  recordOutreach,
  saveNotes,
  setAccountStatus,
  setContactStatus,
  setDoNotMarket,
  updateAccount,
} from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM" };

/**
 * One förening in the pipeline.
 *
 * THE PORTAL DOES NOT SEND THE MAIL. There is no CRM sending path in the product — the only mail
 * Grannsam sends is transactional, through the `send-support-email` and `send-auth-email` edge
 * functions — so the compose section renders the mail, hands it to whatever the admin's mail client
 * is, and then records what they say they sent. That is deliberate for cold outreach: a human reads
 * the thing once more before a real BRF board receives it, and `crm_outreach_events.message_id`
 * stays empty and ready for the day a real sender exists.
 *
 * WHICH TEMPLATE AND WHICH ADDRESS are chosen through `?mall=` and `?kontakt=` on this same page,
 * not with JavaScript. A select plus a GET button re-renders the draft on the server, which keeps
 * the whole portal free of a client bundle and makes every draft a URL you can reopen. The defaults
 * — first active template, primary active address — mean the common case needs no clicks at all.
 */

interface Account {
  id: string;
  community_id: string | null;
  name: string;
  org_number: string | null;
  city: string | null;
  postcode: string | null;
  website: string | null;
  source: string | null;
  status: string | null;
  verification_status: string | null;
  do_not_market: boolean | null;
  do_not_market_reason: string | null;
  email_opt_out: boolean | null;
  first_contacted_at: string | null;
  last_outreach_at: string | null;
  last_reply_at: string | null;
  last_reply_outcome: string | null;
  outreach_count: number | null;
  has_replied: boolean | null;
  notes: string | null;
  created_at: string | null;
  community: { name: string | null } | null;
}

interface Contact {
  id: string;
  name: string | null;
  email: string;
  role: string | null;
  is_primary: boolean;
  email_status: string;
  last_contacted_at: string | null;
  last_replied_at: string | null;
}

interface Template {
  id: string;
  name: string;
  slug: string;
  subject_template: string;
  body_template: string;
  is_active: boolean;
}

interface Event {
  id: string;
  event_type: string;
  subject: string | null;
  body_preview: string | null;
  delivery_status: string | null;
  occurred_at: string;
  payload: unknown;
  contact: { email: string } | null;
  author: { full_name: string | null } | null;
}

export default async function CrmAccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) notFound();

  const supabase = await portalSupabase();
  const { data, error } = await supabase
    .from("crm_accounts")
    .select(
      `id, community_id, name, org_number, city, postcode, website, source, status,
       verification_status, do_not_market, do_not_market_reason, email_opt_out,
       first_contacted_at, last_outreach_at, last_reply_at, last_reply_outcome,
       outreach_count, has_replied, notes, created_at,
       community:community_id (name)`,
    )
    .eq("id", id)
    .maybeSingle();

  if (error) console.error("[portal] could not read the CRM account:", error);
  if (!data) notFound();
  const account = data as unknown as Account;

  const [{ data: contactRows }, { data: templateRows }, { data: eventRows }] = await Promise.all([
    supabase
      .from("crm_contacts")
      .select("id, name, email, role, is_primary, email_status, last_contacted_at, last_replied_at")
      .eq("account_id", id)
      .order("is_primary", { ascending: false })
      .order("email"),
    supabase
      .from("crm_email_templates")
      .select("id, name, slug, subject_template, body_template, is_active")
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("crm_outreach_events")
      .select(
        `id, event_type, subject, body_preview, delivery_status, occurred_at, payload,
         contact:contact_id (email), author:created_by (full_name)`,
      )
      .eq("account_id", id)
      .order("occurred_at", { ascending: false })
      .limit(50),
  ]);

  const contacts = (contactRows ?? []) as Contact[];
  const templates = (templateRows ?? []) as Template[];
  const events = (eventRows ?? []) as unknown as Event[];

  const active = contacts.filter((c) => c.email_status === "active");
  const block = outreachBlock(account, active.length);
  const status = statusOf(account.status);
  const verification = VERIFICATION[account.verification_status ?? "confirmed"];

  // What the draft is for: the chosen address and template, or the sensible defaults.
  const wantedContact = typeof query.kontakt === "string" ? query.kontakt : null;
  const contact = active.find((c) => c.id === wantedContact) ?? active.find((c) => c.is_primary) ?? active[0] ?? null;
  const wantedTemplate = typeof query.mall === "string" ? query.mall : null;
  const template = templates.find((t) => t.id === wantedTemplate) ?? templates[0] ?? null;

  const subject = template ? renderTemplate(template.subject_template, account) : "";
  const body = template ? renderTemplate(template.body_template, account) : "";
  const holes = [...unresolvedPlaceholders(subject), ...unresolvedPlaceholders(body)];

  const idField = <input type="hidden" name="id" value={account.id} />;
  const accountField = <input type="hidden" name="account_id" value={account.id} />;

  return (
    <>
      <Link className="back-link" href="/crm">
        <Icon name="back" size={16} />
        CRM
      </Link>

      <div className="page-head">
        <div style={{ display: "flex", gap: 16, alignItems: "center", minWidth: 0 }}>
          <span className={`lead${account.do_not_market ? " grey" : ""}`} style={{ width: 58, height: 58 }} aria-hidden="true">
            <Icon name={account.do_not_market ? "ban" : "building"} size={26} />
          </span>
          <div style={{ minWidth: 0 }}>
            <h1>{account.name}</h1>
            <p className="lede" style={{ margin: 0 }}>
              <span className={`badge ${status.tone}`}>{status.label}</span>
              {account.do_not_market && (
                <span className="badge red">
                  <Icon name="ban" />
                  Ej utskick
                </span>
              )}
              {account.email_opt_out && (
                <span className="badge red">
                  <Icon name="ban" />
                  Avregistrerad
                </span>
              )}
              {verification && account.verification_status !== "confirmed" && (
                <span className={`badge ${verification.tone}`}>{verification.label}</span>
              )}
              <span>
                {account.city ?? "Ingen ort"}
                {account.org_number ? ` · ${account.org_number}` : ""}
              </span>
            </p>
          </div>
        </div>
      </div>

      <Alert searchParams={query} />

      {block && (
        <div className="stop" role="status">
          <Icon name="ban" size={19} />
          <div>
            <strong>Inga utskick till den här föreningen</strong>
            {block}
          </div>
        </div>
      )}

      <div className="panel pad" style={{ marginTop: 14 }}>
        <dl className="facts">
          <div>
            <dt>
              <Icon name="map-pin" size={14} />
              Ort
            </dt>
            <dd>
              {account.city ?? "—"}
              {account.postcode ? `, ${account.postcode}` : ""}
            </dd>
          </div>
          <div>
            <dt>
              <Icon name="shield" size={14} />
              Organisationsnummer
            </dt>
            <dd>{account.org_number ?? "—"}</dd>
          </div>
          <div>
            <dt>
              <Icon name="globe" size={14} />
              Webbplats
            </dt>
            <dd>
              {account.website ? (
                <a href={account.website} target="_blank" rel="noreferrer nofollow">
                  {account.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                </a>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt>
              <Icon name="send" size={14} />
              Utskick
            </dt>
            <dd>
              {account.outreach_count ?? 0}
              {account.last_outreach_at ? ` · senast ${formatDate(account.last_outreach_at)}` : ""}
            </dd>
          </div>
          <div>
            <dt>
              <Icon name="inbox" size={14} />
              Svar
            </dt>
            <dd>
              {account.has_replied
                ? `${REPLY_OUTCOME[account.last_reply_outcome as keyof typeof REPLY_OUTCOME]?.label ?? account.last_reply_outcome} · ${formatDate(account.last_reply_at)}`
                : account.last_reply_outcome
                  ? (REPLY_OUTCOME[account.last_reply_outcome as keyof typeof REPLY_OUTCOME]?.label ??
                    account.last_reply_outcome)
                  : "Inget än"}
            </dd>
          </div>
          <div>
            <dt>
              <Icon name="clock" size={14} />
              Första kontakt
            </dt>
            <dd>{account.first_contacted_at ? formatDate(account.first_contacted_at) : "—"}</dd>
          </div>
          <div>
            <dt>
              <Icon name="flag" size={14} />
              Källa
            </dt>
            <dd>
              {account.source ?? "—"}
              {verification && account.verification_status !== "confirmed"
                ? ` · ${verification.label.toLowerCase()}`
                : ""}
            </dd>
          </div>
          {account.community_id && (
            <div>
              <dt>
                <Icon name="users" size={14} />
                Förening i Grannsam
              </dt>
              <dd>
                <Link href={`/foreningar?forening=${account.community_id}`}>
                  {account.community?.name ?? "Öppna föreningen"}
                </Link>
              </dd>
            </div>
          )}
        </dl>
      </div>

      {/* ── The draft ───────────────────────────────────────────────────── */}
      <Section icon="send" title="Nästa utskick">
        {block ? (
          <Empty icon="ban">{block}</Empty>
        ) : !template ? (
          <Empty icon="mail">
            Ingen aktiv mall. <Link href="/crm/mallar">Skapa eller aktivera en mall</Link> först.
          </Empty>
        ) : (
          <div className="panel pad">
            <div className="compose">
              {(templates.length > 1 || active.length > 1) && (
                <form className="form" action={`/crm/${account.id}`} method="get">
                  <div className="inline">
                    {templates.length > 1 && (
                      <div className="field" style={{ flex: "1 1 220px" }}>
                        <label htmlFor="mall">Mall</label>
                        <select id="mall" name="mall" defaultValue={template.id}>
                          {templates.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {active.length > 1 && (
                      <div className="field" style={{ flex: "1 1 260px" }}>
                        <label htmlFor="kontakt">Till</label>
                        <select id="kontakt" name="kontakt" defaultValue={contact?.id}>
                          {active.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.email}
                              {c.is_primary ? " (primär)" : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <button type="submit" className="btn secondary">
                      <Icon name="refresh" size={16} />
                      Visa
                    </button>
                  </div>
                </form>
              )}

              <p className="to">
                Till <strong>{contact?.email}</strong>
                {contact?.name ? ` (${contact.name})` : ""} · svar till{" "}
                <strong>{CRM_REPLY_TO}</strong>
              </p>
              <div className="subject">{subject}</div>
              <pre className="draft">{body}</pre>

              {holes.length > 0 && (
                <div className="stop">
                  <Icon name="cross" size={19} />
                  <div>
                    <strong>Mallen har platshållare som inte kunde fyllas</strong>
                    {holes.join(", ")} — rätta mallen innan du skickar.
                  </div>
                </div>
              )}

              <div className="btn-row">
                <a
                  className="btn"
                  href={mailtoFor(contact?.email ?? "", subject, body)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Icon name="mail" size={17} />
                  Öppna i e-postprogrammet
                </a>
                {/* Two steps on purpose: the portal cannot know whether the mail actually left, so
                    the admin says so. One button that claimed to do both would log sends that
                    never happened. */}
                <form action={recordOutreach}>
                  {accountField}
                  <input type="hidden" name="contact_id" value={contact?.id ?? ""} />
                  <input type="hidden" name="template_id" value={template.id} />
                  <input type="hidden" name="subject" value={subject} />
                  <input type="hidden" name="body" value={body} />
                  <button type="submit" className="btn secondary" disabled={holes.length > 0}>
                    <Icon name="check" size={17} />
                    Markera som skickat
                  </button>
                </form>
              </div>
              <p className="help" style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>
                Portalen skickar inte mejlet — den skriver det och antecknar att du gjorde det.
              </p>
            </div>
          </div>
        )}
      </Section>

      {/* ── Contacts ────────────────────────────────────────────────────── */}
      <Section icon="mail" title="Kontakter" count={contacts.length}>
        {contacts.length === 0 ? (
          <Empty icon="mail">Ingen e-postadress än. Lägg till en nedan.</Empty>
        ) : (
          <ul className="stack">
            {contacts.map((c) => {
              const state = CONTACT_STATUS[c.email_status] ?? CONTACT_STATUS.invalid;
              const usable = c.email_status === "active";
              return (
                <li key={c.id} className={`tile${usable ? "" : " accent-red"}`}>
                  <span className={`lead${usable ? "" : " red"}`} aria-hidden="true">
                    <Icon name={usable ? "mail" : "ban"} size={19} />
                  </span>
                  <div className="grow">
                    <div className="title">
                      {c.email}
                      {c.is_primary && (
                        <span className="badge outline">
                          <Icon name="check" />
                          Primär
                        </span>
                      )}
                      {!usable && <span className={`badge ${state.tone}`}>{state.label}</span>}
                    </div>
                    <div className="meta">
                      {c.name ?? "Namn okänt"}
                      {c.role && (
                        <>
                          <span className="dot" aria-hidden="true">
                            ·
                          </span>
                          {c.role}
                        </>
                      )}
                      {c.last_contacted_at && (
                        <>
                          <span className="dot" aria-hidden="true">
                            ·
                          </span>
                          kontaktad {formatDate(c.last_contacted_at)}
                        </>
                      )}
                      {c.last_replied_at && (
                        <>
                          <span className="dot" aria-hidden="true">
                            ·
                          </span>
                          svarade {formatDate(c.last_replied_at)}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="actions">
                    {!c.is_primary && usable && (
                      <form action={makeContactPrimary}>
                        {accountField}
                        <input type="hidden" name="contact_id" value={c.id} />
                        <button
                          type="submit"
                          className="btn secondary small icon"
                          title="Gör till primär kontakt"
                          aria-label="Gör till primär kontakt"
                        >
                          <Icon name="check" />
                        </button>
                      </form>
                    )}
                    <form action={setContactStatus}>
                      {accountField}
                      <input type="hidden" name="contact_id" value={c.id} />
                      <input
                        type="hidden"
                        name="email_status"
                        value={usable ? "opted_out" : "active"}
                      />
                      <button
                        type="submit"
                        className="btn secondary small icon"
                        title={usable ? "Spärra adressen för utskick" : "Använd adressen igen"}
                        aria-label={usable ? "Spärra adressen för utskick" : "Använd adressen igen"}
                      >
                        <Icon name={usable ? "ban" : "refresh"} />
                      </button>
                    </form>
                    <form action={deleteContact}>
                      {accountField}
                      <input type="hidden" name="contact_id" value={c.id} />
                      <button
                        type="submit"
                        className="btn destructive small icon"
                        title="Ta bort kontakten"
                        aria-label="Ta bort kontakten"
                      >
                        <Icon name="trash" />
                      </button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <details className="disclosure" style={{ marginTop: 10 }}>
          <summary>
            <span className="marker" aria-hidden="true">
              <Icon name="plus" size={17} />
            </span>
            Lägg till en kontakt
          </summary>
          <div className="body">
            <form action={addContact} className="form">
              {accountField}
              <div className="inline">
                <div className="field" style={{ flex: "1 1 240px" }}>
                  <label htmlFor="new-email">E-postadress</label>
                  <input id="new-email" name="email" type="text" required placeholder="styrelsen@brf.se" />
                </div>
                <div className="field" style={{ flex: "1 1 160px" }}>
                  <label htmlFor="new-name">Namn</label>
                  <input id="new-name" name="name" type="text" />
                </div>
                <div className="field" style={{ flex: "0 0 140px" }}>
                  <label htmlFor="new-role">Roll</label>
                  <input id="new-role" name="role" type="text" placeholder="board" />
                </div>
              </div>
              <div className="field checkbox">
                <input id="new-primary" name="is_primary" type="checkbox" />
                <label htmlFor="new-primary">Primär kontakt (ersätter nuvarande)</label>
              </div>
              <div className="btn-row">
                <button type="submit" className="btn">
                  <Icon name="plus" size={17} />
                  Lägg till
                </button>
              </div>
            </form>
          </div>
        </details>
      </Section>

      {/* ── What came back ──────────────────────────────────────────────── */}
      <Section
        icon="inbox"
        title="Registrera ett svar"
        hint="Studsar och autosvar räknas inte som svar och ändrar därför inte svarsstatistiken."
      >
        <div className="panel pad">
          <form action={logReply} className="form">
            {accountField}
            <div className="inline">
              <div className="field" style={{ flex: "1 1 240px" }}>
                <label htmlFor="outcome">Vad var svaret?</label>
                <select id="outcome" name="outcome" defaultValue="interested">
                  {REPLY_OUTCOMES.map((key) => (
                    <option key={key} value={key}>
                      {REPLY_OUTCOME[key].label}
                    </option>
                  ))}
                </select>
              </div>
              {contacts.length > 0 && (
                <div className="field" style={{ flex: "1 1 240px" }}>
                  <label htmlFor="reply-contact">Från</label>
                  <select
                    id="reply-contact"
                    name="contact_id"
                    defaultValue={contacts.find((c) => c.is_primary)?.id ?? contacts[0].id}
                  >
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.email}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="field">
              <label htmlFor="note">Vad sa de?</label>
              <textarea
                id="note"
                name="note"
                placeholder="Valfritt, men det här är vad du läser om sex månader."
                style={{ minHeight: 90 }}
              />
            </div>
            <ul className="hint" style={{ margin: 0, paddingLeft: 18 }}>
              {REPLY_OUTCOMES.map((key) => (
                <li key={key}>
                  <strong>{REPLY_OUTCOME[key].label}</strong> — {REPLY_OUTCOME[key].hint}
                </li>
              ))}
            </ul>
            <div className="btn-row">
              <button type="submit" className="btn">
                <Icon name="inbox" size={17} />
                Registrera svaret
              </button>
            </div>
          </form>
        </div>
      </Section>

      {/* ── Timeline ────────────────────────────────────────────────────── */}
      <Section icon="clock" title="Historik" count={events.length}>
        {events.length === 0 ? (
          <Empty icon="clock">Inget har hänt med den här föreningen än.</Empty>
        ) : (
          <div className="panel pad">
            <ul className="timeline">
              {events.map((event) => {
                const kind = EVENT_KIND[event.event_type] ?? {
                  label: event.event_type,
                  icon: "flag",
                  tone: "grey",
                };
                const payload = (event.payload ?? {}) as { outcome?: string; from?: string; to?: string };
                const outcome = payload.outcome
                  ? (REPLY_OUTCOME[payload.outcome as keyof typeof REPLY_OUTCOME]?.label ?? payload.outcome)
                  : null;
                const moved =
                  event.event_type === "status_changed" && payload.from && payload.to
                    ? `${ACCOUNT_STATUS[payload.from as keyof typeof ACCOUNT_STATUS]?.label ?? payload.from} → ${ACCOUNT_STATUS[payload.to as keyof typeof ACCOUNT_STATUS]?.label ?? payload.to}`
                    : null;
                return (
                  <li key={event.id}>
                    <span className={`mark ${kind.tone}`} aria-hidden="true">
                      <Icon name={kind.icon} size={15} />
                    </span>
                    <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                      <div className="what">
                        {kind.label}
                        {outcome ? `: ${outcome}` : ""}
                        {moved ? `: ${moved}` : ""}
                      </div>
                      <div className="when">
                        {formatDateTime(event.occurred_at)}
                        {event.contact?.email ? ` · ${event.contact.email}` : ""}
                        {event.author?.full_name ? ` · ${event.author.full_name}` : ""}
                      </div>
                      {event.subject && <p className="said">{event.subject}</p>}
                      {event.body_preview && !event.subject && (
                        <p className="said">{event.body_preview}</p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Section>

      {/* ── Status, exclusion, notes, facts ─────────────────────────────── */}
      <Section icon="refresh" title="Status">
        <div className="panel pad">
          <form action={setAccountStatus} className="form">
            {idField}
            <div className="inline">
              <div className="field" style={{ flex: "1 1 240px" }}>
                <label htmlFor="status">Status i pipelinen</label>
                <select id="status" name="status" defaultValue={account.status ?? "not_contacted"}>
                  {ACCOUNT_STATUSES.map((key) => (
                    <option key={key} value={key}>
                      {ACCOUNT_STATUS[key].label}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="btn secondary">
                <Icon name="check" size={16} />
                Spara status
              </button>
            </div>
            <span className="help">
              Registrerade utskick och svar flyttar statusen själva. Det här är för när du vet något
              portalen inte vet.
            </span>
          </form>
        </div>
      </Section>

      <Section
        icon="ban"
        title="Utskick"
        hint="En spärrad förening kan inte få utskick härifrån, oavsett vilka adresser som finns."
      >
        <div className="panel pad">
          {account.do_not_market ? (
            <form action={setDoNotMarket} className="form">
              {idField}
              <input type="hidden" name="value" value="false" />
              <p style={{ margin: 0 }}>
                Undantagen sedan importen: <strong>{account.do_not_market_reason ?? "inget skäl angivet"}</strong>
              </p>
              <div className="btn-row">
                <button type="submit" className="btn secondary">
                  <Icon name="refresh" size={17} />
                  Tillåt utskick igen
                </button>
              </div>
            </form>
          ) : (
            <form action={setDoNotMarket} className="form">
              {idField}
              <input type="hidden" name="value" value="true" />
              <div className="field">
                <label htmlFor="reason">Varför ska föreningen undantas?</label>
                <input
                  id="reason"
                  name="reason"
                  type="text"
                  required
                  placeholder="Ingen användbar adress, aldrig varit verksam, ber oss inte höra av oss…"
                />
                <span className="help">Krävs — ett undantag utan skäl går inte att granska senare.</span>
              </div>
              <div className="btn-row">
                <button type="submit" className="btn destructive">
                  <Icon name="ban" size={17} />
                  Undanta från utskick
                </button>
              </div>
            </form>
          )}
        </div>
      </Section>

      <Section icon="pencil" title="Anteckningar">
        <div className="panel pad">
          <form action={saveNotes} className="form">
            {idField}
            <div className="field">
              <label htmlFor="notes" className="sr-only">
                Anteckningar
              </label>
              <textarea
                id="notes"
                name="notes"
                defaultValue={account.notes ?? ""}
                style={{ minHeight: 200 }}
                placeholder="Källor, kontaktvägar, vad som sagts."
              />
            </div>
            <div className="btn-row">
              <button type="submit" className="btn secondary">
                <Icon name="check" size={16} />
                Spara anteckningar
              </button>
            </div>
          </form>
        </div>
      </Section>

      <Section icon="building" title="Uppgifter">
        <div className="panel pad">
          <form action={updateAccount} className="form">
            {idField}
            <div className="field">
              <label htmlFor="edit-name">Föreningens namn</label>
              <input id="edit-name" name="name" type="text" required defaultValue={account.name} maxLength={200} />
            </div>
            <div className="inline">
              <div className="field" style={{ flex: "1 1 180px" }}>
                <label htmlFor="edit-org">Organisationsnummer</label>
                <input id="edit-org" name="org_number" type="text" defaultValue={account.org_number ?? ""} />
              </div>
              <div className="field" style={{ flex: "1 1 160px" }}>
                <label htmlFor="edit-city">Ort</label>
                <input id="edit-city" name="city" type="text" defaultValue={account.city ?? ""} />
              </div>
              <div className="field" style={{ flex: "0 0 140px" }}>
                <label htmlFor="edit-postcode">Postnummer</label>
                <input id="edit-postcode" name="postcode" type="text" defaultValue={account.postcode ?? ""} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="edit-website">Webbplats</label>
              <input id="edit-website" name="website" type="text" defaultValue={account.website ?? ""} />
            </div>
            <div className="btn-row">
              <button type="submit" className="btn secondary">
                <Icon name="check" size={16} />
                Spara uppgifter
              </button>
            </div>
          </form>
        </div>
      </Section>

      <div className="notice">
        <Icon name="shield" size={18} />
        <div>
          <strong>Kalla utskick</strong>
          Adresserna här är styrelseadresser från offentliga källor, inte personuppgifter om boende.
          Varje mejl ska gå att svara &quot;sluta&quot; på — registrera det svaret som{" "}
          <em>Vill inte bli kontaktad</em>, vilket spärrar både adressen och föreningen. En förening
          som är spärrad eller undantagen kan inte få utskick härifrån.
        </div>
      </div>
    </>
  );
}
