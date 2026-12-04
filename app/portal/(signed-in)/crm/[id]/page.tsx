import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { crmStatusLabel, crmStatusTone, crmVerificationLabel } from "@/lib/portal/crm";
import { formatDateTime } from "@/lib/portal/format";
import { Icon } from "../../Icon";
import { Empty, Section } from "../../Section";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM-detaljer" };

interface AccountRow {
  id: string;
  name: string;
  city: string | null;
  postcode: string | null;
  website: string | null;
  org_number: string | null;
  source: string;
  status: string;
  verification_status: string;
  do_not_market: boolean;
  do_not_market_reason: string | null;
  first_contacted_at: string | null;
  last_outreach_at: string | null;
  last_reply_at: string | null;
  last_reply_outcome: string | null;
  outreach_count: number;
  has_replied: boolean;
  email_opt_out: boolean;
  notes: string | null;
  communities: { name: string | null } | null;
}

interface ContactRow {
  id: string;
  name: string | null;
  email: string;
  role: string | null;
  is_primary: boolean;
  email_status: string;
  last_contacted_at: string | null;
  last_replied_at: string | null;
}

interface EventRow {
  id: string;
  event_type: string;
  channel: string;
  subject: string | null;
  body_preview: string | null;
  delivery_status: string | null;
  occurred_at: string;
  payload: Record<string, unknown> | null;
  template: { name: string | null } | null;
}

export default async function CrmDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) notFound();

  const supabase = await portalSupabase();
  const [accountResult, contactsResult, eventsResult] = await Promise.all([
    supabase
      .from("crm_accounts")
      .select(
        "id, name, city, postcode, website, org_number, source, status, verification_status, do_not_market, do_not_market_reason, first_contacted_at, last_outreach_at, last_reply_at, last_reply_outcome, outreach_count, has_replied, email_opt_out, notes, communities:community_id (name)",
      )
      .eq("id", id)
      .single(),
    supabase
      .from("crm_contacts")
      .select("id, name, email, role, is_primary, email_status, last_contacted_at, last_replied_at")
      .eq("account_id", id)
      .order("is_primary", { ascending: false })
      .order("email"),
    supabase
      .from("crm_outreach_events")
      .select(
        "id, event_type, channel, subject, body_preview, delivery_status, occurred_at, payload, template:template_id (name)",
      )
      .eq("account_id", id)
      .order("occurred_at", { ascending: false }),
  ]);

  if (accountResult.error || !accountResult.data) {
    console.error("[portal] could not read crm account:", accountResult.error);
    notFound();
  }
  if (contactsResult.error) console.error("[portal] could not read crm contacts:", contactsResult.error);
  if (eventsResult.error) console.error("[portal] could not read crm events:", eventsResult.error);

  const account = accountResult.data as unknown as AccountRow;
  const contacts = (contactsResult.data ?? []) as ContactRow[];
  const events = (eventsResult.data ?? []) as unknown as EventRow[];

  return (
    <>
      <Link className="back-link" href="/crm">
        <Icon name="back" size={16} />
        Till CRM
      </Link>

      <div className="page-head">
        <div>
          <h1>{account.name}</h1>
          <p className="lede">
            <span className={`badge ${crmStatusTone(account.status)}`}>{crmStatusLabel(account.status)}</span>
            <span className="badge grey">{crmVerificationLabel(account.verification_status)}</span>
            {account.do_not_market && <span className="badge red">Ej för marknadsutskick</span>}
            <span>{account.communities?.name ? `Kopplad till ${account.communities.name}` : "Prospekt i CRM"}</span>
          </p>
        </div>
      </div>

      <Section icon="building" title="BRF-profil">
        <div className="panel pad">
          <dl className="facts">
            <div>
              <dt>Källa</dt>
              <dd>{account.source}</dd>
            </div>
            <div>
              <dt>Organisationsnummer</dt>
              <dd>{account.org_number ?? "—"}</dd>
            </div>
            <div>
              <dt>Ort</dt>
              <dd>{account.city ?? "—"}</dd>
            </div>
            <div>
              <dt>Postnummer</dt>
              <dd>{account.postcode ?? "—"}</dd>
            </div>
            <div>
              <dt>Webbplats</dt>
              <dd>
                {account.website ? (
                  <a href={account.website} target="_blank" rel="noreferrer">
                    {account.website}
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt>Verifiering</dt>
              <dd>{crmVerificationLabel(account.verification_status)}</dd>
            </div>
            <div>
              <dt>Marknadsutskick</dt>
              <dd>{account.do_not_market ? "Nej" : "Ja"}</dd>
            </div>
            <div>
              <dt>Utskick</dt>
              <dd>{account.outreach_count}</dd>
            </div>
            <div>
              <dt>Första outreach</dt>
              <dd>{formatDateTime(account.first_contacted_at)}</dd>
            </div>
            <div>
              <dt>Senaste outreach</dt>
              <dd>{formatDateTime(account.last_outreach_at)}</dd>
            </div>
            <div>
              <dt>Senaste svar</dt>
              <dd>{formatDateTime(account.last_reply_at)}</dd>
            </div>
            <div>
              <dt>Svarat tidigare</dt>
              <dd>{account.has_replied ? "Ja" : "Nej"}</dd>
            </div>
            <div>
              <dt>Avregistrerad</dt>
              <dd>{account.email_opt_out ? "Ja" : "Nej"}</dd>
            </div>
            <div>
              <dt>Senaste svarsutfall</dt>
              <dd>{account.last_reply_outcome ?? "—"}</dd>
            </div>
            {account.do_not_market_reason && (
              <div className="wide">
                <dt>Varför ej marknadsutskick</dt>
                <dd className="prose">{account.do_not_market_reason}</dd>
              </div>
            )}
            {account.notes && (
              <div className="wide">
                <dt>Anteckningar</dt>
                <dd className="prose">{account.notes}</dd>
              </div>
            )}
          </dl>
        </div>
      </Section>

      <Section icon="users" title="Personer och kontaktvägar" count={contacts.length}>
        {contacts.length === 0 ? (
          <Empty icon="mail">Det finns inga registrerade kontaktpersoner eller e-postadresser ännu.</Empty>
        ) : (
          <ul className="stack">
            {contacts.map((contact) => (
              <li key={contact.id} className="tile">
                <div className="lead mint" aria-hidden="true">
                  <Icon name={contact.role === "person" ? "users" : "mail"} size={18} />
                </div>
                <div className="grow">
                  <div className="title">
                    {contact.name ?? contact.email}
                    {contact.is_primary && <span className="badge green">Primär</span>}
                    {contact.role && <span className="badge outline">{contact.role}</span>}
                    <span className={`badge ${contact.email_status === "active" ? "grey" : "red"}`}>
                      {contact.email_status}
                    </span>
                  </div>
                  <div className="meta">
                    {contact.email}
                    {contact.last_contacted_at && (
                      <>
                        <span className="dot" aria-hidden="true">·</span>
                        senast kontaktad {formatDateTime(contact.last_contacted_at)}
                      </>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon="clock" title="Outreach-tidslinje" count={events.length}>
        {events.length === 0 ? (
          <Empty icon="clock">Ingen outreach är loggad för den här BRFen ännu.</Empty>
        ) : (
          <ul className="stack">
            {events.map((event) => (
              <li key={event.id} className="tile">
                <div className={`lead${event.event_type === "email_sent" ? "" : " cream"}`} aria-hidden="true">
                  <Icon name={event.event_type === "email_sent" ? "send" : "mail"} size={18} />
                </div>
                <div className="grow">
                  <div className="title">
                    {eventTitle(event.event_type)}
                    {event.delivery_status && <span className="badge grey">{event.delivery_status}</span>}
                    {event.template?.name && <span className="badge outline">{event.template.name}</span>}
                  </div>
                  {event.subject && <div className="sub">{event.subject}</div>}
                  {event.body_preview && <div className="meta">{event.body_preview}</div>}
                  {typeof event.payload?.recipient === "string" && (
                    <div className="meta">
                      <Icon name="mail" size={14} />
                      {event.payload.recipient}
                    </div>
                  )}
                </div>
                <div className="rail">
                  <span className="when">{formatDateTime(event.occurred_at)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

function eventTitle(type: string): string {
  switch (type) {
    case "email_sent":
      return "E-post skickad";
    case "reply_received":
      return "Svar mottaget";
    case "reply_classified":
      return "Svar klassificerat";
    case "bounce":
      return "E-post studsade";
    case "opt_out":
      return "Avregistrering";
    case "status_changed":
      return "Status uppdaterad";
    default:
      return type;
  }
}
