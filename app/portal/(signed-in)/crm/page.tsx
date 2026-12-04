import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { crmStatusLabel, crmStatusTone, crmVerificationLabel, type CrmStatus } from "@/lib/portal/crm";
import { formatDateTime } from "@/lib/portal/format";
import { Alert } from "../Alert";
import { Icon } from "../Icon";
import { Empty, Section } from "../Section";
import { sendCrmEmails } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM" };

interface AccountRow {
  id: string;
  name: string;
  city: string | null;
  postcode: string | null;
  website: string | null;
  source: string;
  status: CrmStatus;
  verification_status: string;
  do_not_market: boolean;
  do_not_market_reason: string | null;
  first_contacted_at: string | null;
  last_outreach_at: string | null;
  last_reply_at: string | null;
  outreach_count: number;
  has_replied: boolean;
  email_opt_out: boolean;
  community_id: string | null;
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
  name: string;
}

const FILTERS: Array<{ value: "all" | CrmStatus; label: string }> = [
  { value: "all", label: "Alla" },
  { value: "not_contacted", label: "Ej kontaktade" },
  { value: "contacted", label: "Kontaktade" },
  { value: "replied", label: "Svarat" },
  { value: "interested", label: "Intresserade" },
  { value: "bounced", label: "Studsat" },
  { value: "opted_out", label: "Avregistrerade" },
];

export default async function CrmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) notFound();

  const statusFilter = typeof params.status === "string" ? params.status : "all";
  const supabase = await portalSupabase();

  const [accountsResult, contactsResult, templatesResult] = await Promise.all([
    supabase
      .from("crm_accounts")
      .select(
        "id, name, city, postcode, website, source, status, verification_status, do_not_market, do_not_market_reason, first_contacted_at, last_outreach_at, last_reply_at, outreach_count, has_replied, email_opt_out, community_id",
      )
      .order("last_outreach_at", { ascending: true, nullsFirst: true })
      .order("name"),
    supabase
      .from("crm_contacts")
      .select("id, account_id, email, name, is_primary, email_status")
      .order("is_primary", { ascending: false }),
    supabase
      .from("crm_email_templates")
      .select("id, name")
      .eq("is_active", true)
      .order("name"),
  ]);

  if (accountsResult.error) console.error("[portal] could not read crm accounts:", accountsResult.error);
  if (contactsResult.error) console.error("[portal] could not read crm contacts:", contactsResult.error);
  if (templatesResult.error) console.error("[portal] could not read crm templates:", templatesResult.error);

  const accounts = ((accountsResult.data ?? []) as AccountRow[]).filter(
    (account) => statusFilter === "all" || account.status === statusFilter,
  );
  const allAccounts = (accountsResult.data ?? []) as AccountRow[];
  const contacts = (contactsResult.data ?? []) as ContactRow[];
  const templates = (templatesResult.data ?? []) as TemplateRow[];

  const primaryContact = new Map<string, ContactRow>();
  for (const contact of contacts) {
    if (contact.is_primary && contact.email_status === "active" && !primaryContact.has(contact.account_id)) {
      primaryContact.set(contact.account_id, contact);
    }
  }

  const counts = {
    total: allAccounts.length,
    marketable: allAccounts.filter((account) => !account.do_not_market).length,
    excluded: allAccounts.filter((account) => account.do_not_market).length,
    replied: allAccounts.filter((account) => account.has_replied).length,
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>CRM</h1>
          <p className="lede">
            Superadminvy för BRF-lista, första utskick och uppföljning av outreach.
          </p>
        </div>
      </div>

      <Alert searchParams={params} />

      <div className="cards">
        <Stat title="BRFer" value={counts.total} note="Totalt i CRM-listan" />
        <Stat title="Kan kontaktas" value={counts.marketable} note="Ej spärrade för marknadsutskick" live={counts.marketable > 0} />
        <Stat title="Ej för utskick" value={counts.excluded} note="Spärrade för marknadsutskick" />
        <Stat title="Svarat" value={counts.replied} note="Har besvarat outreach" />
      </div>

      <Section icon="mail" title="Skicka första utskick" hint="Markera BRFer i listan, välj mall och skicka. BRFer markerade som ej för marknadsutskick hoppas över. Varje utskick loggas i tidslinjen.">
        {templates.length === 0 ? (
          <Empty icon="mail">Det finns inga aktiva e-postmallar ännu.</Empty>
        ) : (
          <form action={sendCrmEmails} className="form">
            <div className="field" style={{ maxWidth: 360 }}>
              <label htmlFor="template">Mall</label>
              <select id="template" name="template" defaultValue={templates[0]?.id ?? ""}>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="btn-row">
              <button type="submit" className="btn" disabled={accounts.length === 0}>
                <Icon name="send" size={17} />
                Skicka till markerade BRFer
              </button>
            </div>

            <Section icon="building" title="BRF-lista" count={accounts.length}>
              <div className="btn-row" style={{ marginBottom: 6 }}>
                {FILTERS.map((filter) => (
                  <Link
                    key={filter.value}
                    className={`btn small ${statusFilter === filter.value ? "" : "secondary"}`}
                    href={filter.value === "all" ? "/crm" : `/crm?status=${encodeURIComponent(filter.value)}`}
                  >
                    {filter.label}
                  </Link>
                ))}
              </div>

              {accounts.length === 0 ? (
                <Empty icon="building">Inga BRFer matchar det filtret ännu.</Empty>
              ) : (
                <ul className="stack">
                  {accounts.map((account) => {
                    const contact = primaryContact.get(account.id) ?? null;
                    const canSelect = !account.do_not_market && Boolean(contact);
                    return (
                      <li
                        key={account.id}
                        className={`tile${account.do_not_market ? " accent-red" : account.status === "not_contacted" ? " accent-amber" : ""}`}
                      >
                        <div className={`lead${account.do_not_market ? " red" : ""}`} aria-hidden="true">
                          <Icon name="building" size={20} />
                        </div>

                        <div className="grow">
                          <div className="title">
                            <label style={{ display: "inline-flex", alignItems: "center", gap: 10, cursor: canSelect ? "pointer" : "default" }}>
                              <input
                                type="checkbox"
                                name="account"
                                value={account.id}
                                defaultChecked={canSelect && account.status === "not_contacted"}
                                disabled={!canSelect}
                              />
                              <span>{account.name}</span>
                            </label>
                            <span className={`badge ${crmStatusTone(account.status)}`}>
                              {crmStatusLabel(account.status)}
                            </span>
                            <span className="badge grey">{crmVerificationLabel(account.verification_status)}</span>
                            {account.do_not_market && <span className="badge red">Ej för marknadsutskick</span>}
                          </div>
                          <div className="meta">
                            <Icon name="mail" size={14} />
                            {contact?.email ?? "Ingen aktiv primär e-post"}
                            {account.city && (
                              <>
                                <span className="dot" aria-hidden="true">·</span>
                                <Icon name="map-pin" size={14} />
                                {account.city}
                              </>
                            )}
                            {account.website && (
                              <>
                                <span className="dot" aria-hidden="true">·</span>
                                webb
                              </>
                            )}
                            <span className="dot" aria-hidden="true">·</span>
                            {account.outreach_count} utskick
                            {account.last_outreach_at && (
                              <>
                                <span className="dot" aria-hidden="true">·</span>
                                senast {formatDateTime(account.last_outreach_at)}
                              </>
                            )}
                          </div>
                          {account.do_not_market && account.do_not_market_reason && (
                            <div className="sub clamp">{account.do_not_market_reason}</div>
                          )}
                        </div>

                        <div className="actions">
                          <Link className="btn secondary small" href={`/crm/${account.id}`}>
                            <Icon name="chevron" />
                            Detaljer
                          </Link>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
          </form>
        )}
      </Section>
    </>
  );
}

function Stat({
  title,
  value,
  note,
  live = false,
}: {
  title: string;
  value: number;
  note: string;
  live?: boolean;
}) {
  return (
    <div className={`card${live ? " live" : ""}`}>
      <div className="mark">
        <Icon name="mail" size={18} />
      </div>
      <div className="value">{value}</div>
      <h2>{title}</h2>
      <p>{note}</p>
    </div>
  );
}
