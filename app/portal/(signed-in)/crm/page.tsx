import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { formatWhen, preview } from "@/lib/portal/format";
import { VERIFICATION, statusOf } from "@/lib/portal/crm";
import { Alert } from "../Alert";
import { Icon } from "../Icon";
import { Empty, Section } from "../Section";
import { createAccount, sendFirstOutreach } from "./actions";
import { CrmSendBar } from "./CrmSelection";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM" };

/**
 * The outreach pipeline: which BRFs we have written to, who answered, and who is next.
 *
 * Staff-only, and `notFound()` rather than a redirect for a BRF admin who arrives here — same rule
 * as /foreningar: they are allowed in the portal, just not on this page, and a 404 says "no such
 * page for you" without confirming what lives at it.
 *
 * THE VIEWS ARE THE POINT. 37 imported föreningar is already more than fits on a screen, and 14 of
 * them must never be written to. A flat list sorted by name makes "who do I write to next" a
 * reading exercise; the view chips answer it in one click and carry their own counts, which is also
 * why there is no separate row of stat cards above them.
 */

interface Account {
  id: string;
  name: string;
  org_number: string | null;
  city: string | null;
  status: string | null;
  verification_status: string | null;
  do_not_market: boolean | null;
  do_not_market_reason: string | null;
  email_opt_out: boolean | null;
  outreach_count: number | null;
  last_outreach_at: string | null;
  last_reply_at: string | null;
  last_reply_outcome: string | null;
  notes: string | null;
}

interface Contact {
  account_id: string;
  email: string;
  is_primary: boolean;
  email_status: string;
}

type ViewKey = "att-kontakta" | "svar" | "kontaktade" | "ej-utskick" | "alla";

const VIEWS: { key: ViewKey; label: string; icon: string; hint: string }[] = [
  {
    key: "att-kontakta",
    label: "Att kontakta",
    icon: "send",
    hint: "Inte kontaktade än, tillåtna för utskick och med en aktiv e-postadress. Mejlet går till den adressen, från info@grannsam.nu.",
  },
  { key: "svar", label: "Svar", icon: "inbox", hint: "Har svarat och väntar på dig." },
  { key: "kontaktade", label: "Kontaktade", icon: "check", hint: "Mejl har gått ut, inget svar än." },
  {
    key: "ej-utskick",
    label: "Ej utskick",
    icon: "ban",
    hint: "Undantagna från utskick, eller utan användbar adress.",
  },
  { key: "alla", label: "Alla", icon: "building", hint: "Hela listan." },
];

/** Needs-you first, then the rest in pipeline order. Only used by the "Alla" view. */
const PRIORITY: string[] = [
  "interested",
  "replied",
  "not_contacted",
  "contacted",
  "not_now",
  "not_interested",
  "bounced",
  "opted_out",
];

export default async function CrmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) notFound();

  const supabase = await portalSupabase();
  const query = typeof params.q === "string" ? params.q.trim() : "";
  const view: ViewKey =
    typeof params.vy === "string" && VIEWS.some((v) => v.key === params.vy)
      ? (params.vy as ViewKey)
      : "att-kontakta";

  // One read of the whole table and one of the whole contact list, then the views are computed here
  // rather than as five round trips. At a few hundred föreningar that is the cheaper shape by far;
  // past a few thousand it wants the counts moved into SQL, which is what the comment below the
  // list says out loud instead of letting the page quietly start lying about totals.
  const [{ data: accountRows, error }, { data: contactRows, error: contactError }] = await Promise.all([
    supabase
      .from("crm_accounts")
      .select(
        `id, name, org_number, city, status, verification_status, do_not_market,
         do_not_market_reason, email_opt_out, outreach_count, last_outreach_at,
         last_reply_at, last_reply_outcome, notes`,
      )
      .order("name")
      .limit(1000),
    supabase.from("crm_contacts").select("account_id, email, is_primary, email_status").limit(4000),
  ]);

  if (error) console.error("[portal] could not list CRM accounts:", error);
  if (contactError) console.error("[portal] could not list CRM contacts:", contactError);

  // An empty list and a missing table look identical once the error is swallowed, and they mean
  // opposite things. This page's tables arrived in the app repo on 2026-12-04 and reach a backend
  // only when its migrations are pushed, so a backend that has not had them yet — prod, today —
  // would otherwise render a confident "Inget här just nu" over a schema that does not exist.
  // 42P01 is "relation does not exist"; PGRST204/42703 is a column the migration has not added.
  const missing = error
    ? ["42P01", "42703", "PGRST204", "PGRST205"].includes((error as { code?: string }).code ?? "")
    : false;

  const accounts = (accountRows ?? []) as Account[];
  const contacts = (contactRows ?? []) as Contact[];

  const byAccount = new Map<string, Contact[]>();
  for (const contact of contacts) {
    const list = byAccount.get(contact.account_id) ?? [];
    list.push(contact);
    byAccount.set(contact.account_id, list);
  }
  /** The address a mail would actually go to: the primary if it is usable, else any active one. */
  const reachable = (id: string) => {
    const list = byAccount.get(id) ?? [];
    const active = list.filter((c) => c.email_status === "active");
    return active.find((c) => c.is_primary) ?? active[0] ?? null;
  };
  const blocked = (account: Account) =>
    Boolean(account.do_not_market) || Boolean(account.email_opt_out) || !reachable(account.id);

  const inView = (account: Account, key: ViewKey): boolean => {
    const status = account.status ?? "not_contacted";
    switch (key) {
      case "att-kontakta":
        return status === "not_contacted" && !blocked(account);
      case "svar":
        return statusOf(status).needsYou;
      case "kontaktade":
        return status === "contacted";
      case "ej-utskick":
        return blocked(account);
      case "alla":
        return true;
    }
  };

  const counts = Object.fromEntries(
    VIEWS.map((v) => [v.key, accounts.filter((a) => inView(a, v.key)).length]),
  ) as Record<ViewKey, number>;

  const needle = query.toLowerCase();
  let rows = accounts.filter((a) => inView(a, view));
  if (needle) {
    rows = rows.filter(
      (a) =>
        a.name.toLowerCase().includes(needle) ||
        (a.city ?? "").toLowerCase().includes(needle) ||
        (a.org_number ?? "").includes(needle) ||
        (byAccount.get(a.id) ?? []).some((c) => c.email.toLowerCase().includes(needle)),
    );
  }
  if (view === "alla") {
    rows = [...rows].sort((a, b) => {
      const byPriority =
        PRIORITY.indexOf(a.status ?? "not_contacted") - PRIORITY.indexOf(b.status ?? "not_contacted");
      return byPriority !== 0 ? byPriority : a.name.localeCompare(b.name, "sv");
    });
  }

  const current = VIEWS.find((v) => v.key === view)!;
  const href = (key: ViewKey) => `/crm?vy=${key}${query ? `&q=${encodeURIComponent(query)}` : ""}`;
  // The chip count is the whole queue. A search narrows the list, so the heading has to say both
  // numbers — "1" next to a chip that says "23" otherwise reads as a broken count.
  const hitCount = query
    ? rows.length === 1
      ? `1 träff på "${query}"`
      : `${rows.length} träffar på "${query}"`
    : null;
  const listHint = hitCount ? `${hitCount}. ${current.hint}` : current.hint;
  const listCount = hitCount ? `${rows.length} av ${counts[view]}` : undefined;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>CRM</h1>
          <p className="lede">
            Föreningar vi hör av oss till, vad som skickats och vad de svarat. Bara Grannsams
            personal ser den här sidan.
          </p>
        </div>
      </div>

      <Alert searchParams={params} />

      {error && (
        <div className="stop" role="status">
          <Icon name="cross" size={19} />
          <div>
            <strong>
              {missing
                ? "CRM-tabellerna finns inte i den här databasen"
                : "Listan kunde inte läsas"}
            </strong>
            {missing ? (
              <>
                Migrationerna <code>20261205002000_portal_crm_mvp</code> och{" "}
                <code>20261205004500_portal_crm_marketing_flags</code> i appens repo måste vara
                körda mot den här backenden först. Sidan är alltså inte tom — den kan inte fråga.
              </>
            ) : (
              "Något gick fel mot databasen. Felet ligger i serverloggen."
            )}
          </div>
        </div>
      )}

      <div className="views" role="tablist" aria-label="Urval">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={href(v.key)}
            className={`view${v.key === view ? " on" : ""}${counts[v.key] === 0 && v.key !== view ? " quiet" : ""}`}
            aria-current={v.key === view ? "page" : undefined}
          >
            <Icon name={v.icon} size={15} />
            {v.label}
            <span className="n">{counts[v.key]}</span>
          </Link>
        ))}
      </div>

      {/* A GET form, so the result is a URL you can keep, and no JavaScript is involved. */}
      <form className="finder" action="/crm" method="get">
        <input type="hidden" name="vy" value={view} />
        <label className="sr-only" htmlFor="q">
          Sök förening, ort, org.nr eller adress
        </label>
        <Icon name="search" size={17} />
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Sök förening, ort, org.nr eller e-postadress"
        />
        <button type="submit" className="btn secondary small">
          Sök
        </button>
        {query && (
          <Link className="btn ghost small" href={`/crm?vy=${view}`}>
            Rensa
          </Link>
        )}
      </form>

      {view === "att-kontakta" && rows.length > 0 ? (
        <form id="crm-send" action={sendFirstOutreach}>
          <Section
            icon={current.icon}
            title={current.label}
            count={rows.length}
            countLabel={listCount}
            hint={listHint}
          >
            <CrmSendBar total={rows.length} />
            <ul className="stack">
              {rows.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  contact={reachable(account.id)}
                  contacts={byAccount.get(account.id) ?? []}
                  selectable
                  showStatus={false}
                />
              ))}
            </ul>
          </Section>
        </form>
      ) : (
        <Section icon={current.icon} title={current.label} count={rows.length} countLabel={listCount} hint={listHint}>
          {rows.length === 0 ? (
            <Empty icon={current.icon}>
              {query ? `Inget svarar på "${query}" i det här urvalet.` : "Inget här just nu."}
            </Empty>
          ) : (
            <ul className="stack">
              {rows.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  contact={reachable(account.id)}
                  contacts={byAccount.get(account.id) ?? []}
                  showStatus={view !== "kontaktade"}
                />
              ))}
            </ul>
          )}
        </Section>
      )}

      {accounts.length >= 1000 && (
        <p className="hint" style={{ marginTop: 14 }}>
          Visar de 1000 första föreningarna. Fler än så behöver räkning och sökning i databasen i
          stället för här — se <code>app/portal/(signed-in)/crm/page.tsx</code>.
        </p>
      )}

      <div className="section">
        <details className="disclosure">
          <summary>
            <span className="marker" aria-hidden="true">
              <Icon name="plus" size={17} />
            </span>
            Lägg till en förening
          </summary>
          <div className="body">
            <p className="hint">
              För en förening du hittat själv. Importerade listor läggs in som migrationer i
              appens repo, inte här.
            </p>
            <form action={createAccount} className="form">
              <div className="field">
                <label htmlFor="name">Föreningens namn</label>
                <input id="name" name="name" type="text" required maxLength={200} placeholder="Brf Exempel" />
              </div>
              <div className="inline">
                <div className="field" style={{ flex: "1 1 180px" }}>
                  <label htmlFor="org_number">Organisationsnummer</label>
                  <input id="org_number" name="org_number" type="text" placeholder="769600-0000" />
                </div>
                <div className="field" style={{ flex: "1 1 160px" }}>
                  <label htmlFor="city">Ort</label>
                  <input id="city" name="city" type="text" />
                </div>
                <div className="field" style={{ flex: "0 0 140px" }}>
                  <label htmlFor="postcode">Postnummer</label>
                  <input id="postcode" name="postcode" type="text" placeholder="123 45" />
                </div>
              </div>
              <div className="field">
                <label htmlFor="website">Webbplats</label>
                <input id="website" name="website" type="text" placeholder="https://" />
              </div>
              <div className="inline">
                <div className="field" style={{ flex: "1 1 240px" }}>
                  <label htmlFor="email">E-postadress</label>
                  <input id="email" name="email" type="text" placeholder="styrelsen@brf.se" />
                  <span className="help">Valfri. Blir föreningens primära kontakt.</span>
                </div>
                <div className="field" style={{ flex: "0 0 160px" }}>
                  <label htmlFor="role">Roll</label>
                  <input id="role" name="role" type="text" placeholder="board" />
                </div>
              </div>
              <div className="field">
                <label htmlFor="notes">Anteckningar</label>
                <textarea id="notes" name="notes" placeholder="Var kommer uppgifterna ifrån?" />
              </div>
              <div className="btn-row">
                <button type="submit" className="btn">
                  <Icon name="building" size={17} />
                  Lägg till
                </button>
              </div>
            </form>
          </div>
        </details>
      </div>
    </>
  );
}

function AccountRow({
  account,
  contact,
  contacts,
  selectable = false,
  showStatus = true,
}: {
  account: Account;
  contact: { email: string } | null;
  contacts: { email: string; email_status: string }[];
  selectable?: boolean;
  /** False when every row in the view shares one status, so the badge would only repeat the heading. */
  showStatus?: boolean;
}) {
  const status = statusOf(account.status);
  const verification = VERIFICATION[account.verification_status ?? "confirmed"];
  const stopped = Boolean(account.do_not_market) || Boolean(account.email_opt_out);
  const canSelect = selectable && contact && !stopped;
  // Only rows that are not ordinary get an edge mark: green when someone is interested, amber when
  // a reply is waiting. A selected outreach row uses the same tick, via `.is-selected`.
  const accent = account.status === "interested" ? " accent-green" : status.needsYou ? " accent-amber" : "";
  const when = account.last_reply_at
    ? formatWhen(account.last_reply_at)
    : account.last_outreach_at
      ? formatWhen(account.last_outreach_at)
      : null;

  return (
    <li className={`tile crm-row${accent}${canSelect ? " is-selected" : ""}`}>
      {canSelect && (
        <label className="pick">
          <input type="checkbox" name="account" value={account.id} defaultChecked />
          <span className="sr-only">Markera {account.name}</span>
        </label>
      )}
      <Link href={`/crm/${account.id}`} className="crm-row-link">
        <span className={`lead${stopped ? " grey" : ""}`} aria-hidden="true">
          <Icon name={stopped ? "ban" : "building"} size={20} />
        </span>
        <div className="grow">
          <div className="title">
            <span className="crm-name">{account.name}</span>
            {showStatus && <span className={`badge ${status.tone}`}>{status.label}</span>}
            {account.do_not_market && (
              <span className="badge red" title={account.do_not_market_reason ?? undefined}>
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
          </div>
          <div className="sub clamp">
            {contact?.email ??
              (contacts.length > 0
                ? `${contacts[0].email} — ingen aktiv adress`
                : "Ingen e-postadress")}
          </div>
          <div className="meta">
            {account.city && (
              <>
                <Icon name="map-pin" size={14} />
                {account.city}
                <span className="dot" aria-hidden="true">
                  ·
                </span>
              </>
            )}
            {account.org_number ?? "org.nr saknas"}
            <span className="dot" aria-hidden="true">
              ·
            </span>
            {(account.outreach_count ?? 0) === 0
              ? "inget utskick"
              : `${account.outreach_count} utskick`}
            {account.last_reply_outcome && (
              <>
                <span className="dot" aria-hidden="true">
                  ·
                </span>
                {preview(account.last_reply_outcome, 20)}
              </>
            )}
          </div>
        </div>
        <div className={`rail${when ? "" : " only-chev"}`}>
          {when && <span className="when">{when}</span>}
          <Icon name="chevron" size={18} className="chev" />
        </div>
      </Link>
    </li>
  );
}
