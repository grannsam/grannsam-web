"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { statusOf, VERIFICATION, type AccountStatus } from "@/lib/portal/crm";
import { formatDateTime } from "@/lib/portal/format";
import { Empty } from "../Section";
import { Icon } from "../Icon";

const PAGE_SIZE = 10;

export interface CrmListAccount {
  id: string;
  name: string;
  city: string | null;
  postcode: string | null;
  website: string | null;
  source: string;
  status: AccountStatus;
  verification_status: string;
  do_not_market: boolean;
  do_not_market_reason: string | null;
  last_outreach_at: string | null;
  outreach_count: number;
}

export interface CrmListContact {
  email: string;
  name: string | null;
}

/** Fold accents and punctuation so "ursvik", "BRF", and partial emails still hit. */
function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9@._+-]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function haystackFor(account: CrmListAccount, contact: CrmListContact | null): string {
  return normalize(
    [
      account.name,
      account.city,
      account.postcode,
      account.website,
      account.source,
      account.do_not_market_reason,
      statusOf(account.status).label,
      VERIFICATION[account.verification_status]?.label,
      contact?.email,
      contact?.name,
    ]
      .filter(Boolean)
      .join(" "),
  );
}

function matchesQuery(account: CrmListAccount, contact: CrmListContact | null, query: string): boolean {
  const tokens = normalize(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = haystackFor(account, contact);
  return tokens.every((token) => haystack.includes(token));
}

export function CrmAccountList({
  accounts,
  contactsByAccount,
  selectable,
  showSend,
}: {
  accounts: CrmListAccount[];
  contactsByAccount: Record<string, CrmListContact | undefined>;
  selectable: boolean;
  showSend: boolean;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    return accounts.filter((account) =>
      matchesQuery(account, contactsByAccount[account.id] ?? null, query),
    );
  }, [accounts, contactsByAccount, query]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const start = (safePage - 1) * PAGE_SIZE;
  const visibleIds = new Set(filtered.slice(start, start + PAGE_SIZE).map((account) => account.id));

  return (
    <div className="crm-list">
      <div className="field crm-search">
        <label htmlFor="crm-q">Sök</label>
        <input
          id="crm-q"
          type="search"
          value={query}
          placeholder="Namn, ort, postnummer, e-post, webb…"
          autoComplete="off"
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
        />
        <p className="help">
          {query.trim()
            ? `${filtered.length} av ${accounts.length} matchar`
            : `${accounts.length} i listan`}
        </p>
      </div>

      {filtered.length === 0 ? (
        <Empty icon="building">
          {query.trim() ? "Inga BRFer matchar sökningen." : "Inga BRFer att visa här."}
        </Empty>
      ) : (
        <>
          <ul className="stack">
            {filtered.map((account) => {
              const contact = contactsByAccount[account.id] ?? null;
              const canSelect = selectable && !account.do_not_market && Boolean(contact);
              const onPage = visibleIds.has(account.id);
              const detailHref = `/crm/${account.id}`;
              return (
                <li
                  key={account.id}
                  className={`tile crm-tile${account.do_not_market ? " accent-red" : account.status === "not_contacted" ? " accent-amber" : ""}`}
                  hidden={!onPage}
                >
                  <div className={`lead${account.do_not_market ? " red" : ""}`} aria-hidden="true">
                    <Icon name={account.do_not_market ? "ban" : "building"} size={20} />
                  </div>

                  {selectable ? (
                    <label className={`crm-tile-select${canSelect ? "" : " is-disabled"}`}>
                      <span className="crm-check" aria-hidden="true">
                        <input type="checkbox" name="account" value={account.id} disabled={!canSelect} />
                      </span>
                      <span className="grow crm-tile-body">
                        <AccountSummary account={account} contact={contact} />
                      </span>
                    </label>
                  ) : (
                    <div className="grow crm-tile-body">
                      <AccountSummary account={account} contact={contact} />
                    </div>
                  )}

                  <div className="actions crm-tile-actions">
                    <Link className="btn secondary small crm-detail-btn" href={detailHref} aria-label={`Detaljer för ${account.name}`}>
                      <Icon name="chevron" />
                      <span className="crm-detail-label">Detaljer</span>
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>

          {pageCount > 1 ? (
            <div className="crm-pager" role="navigation" aria-label="Sidindelning">
              <button
                type="button"
                className="btn secondary small"
                disabled={safePage <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Föregående
              </button>
              <span className="crm-pager-status">
                Sida {safePage} av {pageCount}
              </span>
              <button
                type="button"
                className="btn secondary small"
                disabled={safePage >= pageCount}
                onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
              >
                Nästa
              </button>
            </div>
          ) : null}
        </>
      )}

      {showSend ? (
        <div className="btn-row crm-send">
          <button type="submit" className="btn" disabled={accounts.length === 0}>
            <Icon name="send" size={17} />
            Skicka till markerade BRFer
          </button>
        </div>
      ) : null}
    </div>
  );
}

function AccountSummary({
  account,
  contact,
}: {
  account: CrmListAccount;
  contact: CrmListContact | null;
}) {
  return (
    <>
      <div className="title">
        <span className="crm-name">{account.name}</span>
        <span className="crm-badges">
          <span className={`badge ${statusOf(account.status).tone}`}>{statusOf(account.status).label}</span>
          <span className="badge grey">{VERIFICATION[account.verification_status]?.label ?? account.verification_status}</span>
          {account.do_not_market && <span className="badge red">Ej för marknadsutskick</span>}
        </span>
      </div>
      <div className="meta">
        <Icon name="mail" size={14} />
        <span className="crm-meta-text">
          {contact?.email ?? "Ingen aktiv primär e-post"}
          {account.city ? ` · ${account.city}${account.postcode ? ` ${account.postcode}` : ""}` : ""}
          {account.website ? " · webb" : ""}
          {` · ${account.outreach_count} utskick`}
          {account.last_outreach_at ? ` · senast ${formatDateTime(account.last_outreach_at)}` : ""}
        </span>
      </div>
      {account.do_not_market && account.do_not_market_reason ? (
        <div className="sub clamp">{account.do_not_market_reason}</div>
      ) : null}
    </>
  );
}
