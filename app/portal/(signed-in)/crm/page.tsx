import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import type { CrmStatus } from "@/lib/portal/crm";
import { Alert } from "../Alert";
import { Icon } from "../Icon";
import { Empty, Section } from "../Section";
import { sendCrmEmails } from "./actions";
import { CrmAccountList, type CrmListAccount, type CrmListContact } from "./CrmAccountList";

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

function crmListHref(opts: { view?: "excluded"; status?: string }) {
  const params = new URLSearchParams();
  if (opts.view === "excluded") params.set("view", "excluded");
  if (opts.status && opts.status !== "all") params.set("status", opts.status);
  const query = params.toString();
  return query ? `/crm?${query}` : "/crm";
}

function toListAccount(account: AccountRow): CrmListAccount {
  return {
    id: account.id,
    name: account.name,
    city: account.city,
    postcode: account.postcode,
    website: account.website,
    source: account.source,
    status: account.status,
    verification_status: account.verification_status,
    do_not_market: account.do_not_market,
    do_not_market_reason: account.do_not_market_reason,
    last_outreach_at: account.last_outreach_at,
    outreach_count: account.outreach_count,
  };
}

export default async function CrmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) notFound();

  const statusFilter = typeof params.status === "string" ? params.status : "all";
  const excludedView = params.view === "excluded";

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

  const allAccounts = (accountsResult.data ?? []) as AccountRow[];
  const contacts = (contactsResult.data ?? []) as ContactRow[];
  const templates = (templatesResult.data ?? []) as TemplateRow[];

  const marketableAccounts = allAccounts.filter((account) => !account.do_not_market);
  const excludedAccounts = allAccounts.filter((account) => account.do_not_market);
  const pool = excludedView ? excludedAccounts : marketableAccounts;
  const accounts = pool.filter(
    (account) => statusFilter === "all" || account.status === statusFilter,
  );

  const contactsByAccount: Record<string, CrmListContact | undefined> = {};
  for (const contact of contacts) {
    if (contact.is_primary && contact.email_status === "active" && !contactsByAccount[contact.account_id]) {
      contactsByAccount[contact.account_id] = { email: contact.email, name: contact.name };
    }
  }

  const listAccounts = accounts.map(toListAccount);

  const counts = {
    total: allAccounts.length,
    marketable: marketableAccounts.length,
    excluded: excludedAccounts.length,
    replied: marketableAccounts.filter((account) => account.has_replied).length,
  };

  return (
    <>
      <div className="page-head">
        <div>
          {excludedView ? (
            <Link className="back-link" href={crmListHref({ status: statusFilter })}>
              <Icon name="chevron" />
              Tillbaka till CRM
            </Link>
          ) : null}
          <h1>{excludedView ? "Ej för marknadsutskick" : "CRM"}</h1>
          <p className="lede">
            {excludedView
              ? "BRFer som är spärrade för marknadsutskick. De syns inte i utskickslistan."
              : "Superadminvy för BRF-lista, första utskick och uppföljning av outreach."}
          </p>
        </div>
      </div>

      <Alert searchParams={params} />

      {!excludedView ? (
        <div className="cards">
          <Stat title="BRFer" value={counts.total} note="Totalt i CRM-listan" />
          <Stat title="Kan kontaktas" value={counts.marketable} note="Ej spärrade för marknadsutskick" live={counts.marketable > 0} />
          <Link className="card" href={crmListHref({ view: "excluded" })}>
            <div className="mark">
              <Icon name="ban" size={18} />
            </div>
            <div className="value">{counts.excluded}</div>
            <h2>Ej för utskick</h2>
            <p>Spärrade för marknadsutskick — öppna listan</p>
          </Link>
          <Stat title="Svarat" value={counts.replied} note="Har besvarat outreach" />
        </div>
      ) : (
        <div className="cards">
          <Stat title="Spärrade" value={counts.excluded} note="Ej för marknadsutskick" />
          <Stat title="I CRM totalt" value={counts.total} note="Inklusive kontaktbara" />
        </div>
      )}

      {!excludedView ? (
        <Section
          icon="mail"
          title="Skicka första utskick"
          hint="Markera BRFer i listan, välj mall och skicka. Spärrade BRFer ligger under Ej för marknadsutskick. Varje utskick loggas i tidslinjen."
        >
          {templates.length === 0 ? (
            <Empty icon="mail">Det finns inga aktiva e-postmallar ännu.</Empty>
          ) : (
            <form action={sendCrmEmails} className="form">
              <div className="field">
                <label id="template-label">Mall</label>
                <div className="choice-row" role="radiogroup" aria-labelledby="template-label">
                  {templates.map((template, index) => (
                    <label key={template.id} className="choice">
                      <input
                        type="radio"
                        name="template"
                        value={template.id}
                        defaultChecked={index === 0}
                      />
                      <span>{template.name}</span>
                    </label>
                  ))}
                </div>
              </div>

              <Section icon="building" title="BRF-lista" count={accounts.length}>
                <StatusFilters statusFilter={statusFilter} excludedView={false} />
                <CrmAccountList
                  accounts={listAccounts}
                  contactsByAccount={contactsByAccount}
                  selectable
                  showSend
                />
              </Section>
            </form>
          )}
        </Section>
      ) : (
        <Section icon="ban" title="Spärrade BRFer" count={accounts.length} hint="Dessa hoppas över vid utskick.">
          <StatusFilters statusFilter={statusFilter} excludedView />
          <CrmAccountList
            accounts={listAccounts}
            contactsByAccount={contactsByAccount}
            selectable={false}
            showSend={false}
          />
        </Section>
      )}
    </>
  );
}

function StatusFilters({
  statusFilter,
  excludedView,
}: {
  statusFilter: string;
  excludedView: boolean;
}) {
  return (
    <div className="btn-row" style={{ marginBottom: 14 }}>
      {FILTERS.map((filter) => (
        <Link
          key={filter.value}
          className={`btn small ${statusFilter === filter.value ? "" : "secondary"}`}
          href={crmListHref({
            view: excludedView ? "excluded" : undefined,
            status: filter.value,
          })}
        >
          {filter.label}
        </Link>
      ))}
    </div>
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
