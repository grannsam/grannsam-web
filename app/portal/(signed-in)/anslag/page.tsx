import Link from "next/link";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope } from "@/lib/portal/scope";
import { formatDate, formatDateTime, hasExpired, preview } from "@/lib/portal/format";
import { Alert } from "../Alert";
import { CommunityPicker } from "../CommunityPicker";
import { Icon } from "../Icon";
import { createAnnouncement, setAnnouncementPin } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Anslag" };

interface Row {
  id: number;
  created_at: string;
  content: string;
  headline: string | null;
  pin: boolean;
  expiration_date: string | null;
  created_by: string;
  author: { full_name: string | null } | null;
}

export default async function AnslagPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requirePortalUser();
  const scope = await resolveScope(user, params);
  const supabase = await portalSupabase();

  const { data, error } = scope.communityId
    ? await supabase
        .from("announcements")
        .select("id, created_at, content, headline, pin, expiration_date, created_by, author:created_by (full_name)")
        .eq("community_id", scope.communityId)
        .order("created_at", { ascending: false })
    : { data: [], error: null };

  if (error) console.error("[portal] could not read announcements:", error);
  const rows = (data ?? []) as unknown as Row[];

  const pinned = rows.find((r) => r.pin) ?? null;
  const active = rows.filter((r) => !r.pin && !hasExpired(r.expiration_date));
  const expired = rows.filter((r) => !r.pin && hasExpired(r.expiration_date));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Anslag</h1>
          <p className="lede">
            Anslagstavlan för {scope.communityName ?? "föreningen"}. Ett anslag kan fastnålas — då
            visas det först i appen.
          </p>
        </div>
        <CommunityPicker scope={scope} action="/anslag" />
      </div>

      <Alert searchParams={params} />

      {/* A disclosure, not a form at the top of the page. An admin comes here far more often to
          look at the notice board than to write to it, and a page that opens with an empty textarea
          reads as a form with a list attached rather than a notice board you can add to. */}
      <details className="disclosure">
        <summary>
          <Icon name="plus" size={18} className="marker" />
          Skriv ett nytt anslag
        </summary>
        <div className="body">
        <form action={createAnnouncement} className="form">
          {user.isSuperAdmin && scope.communityId && (
            <input type="hidden" name="forening" value={scope.communityId} />
          )}
          <div className="field">
            <label htmlFor="headline">Rubrik</label>
            <input id="headline" name="headline" type="text" maxLength={120} placeholder="Valfri" />
          </div>
          <div className="field">
            <label htmlFor="content">Text</label>
            <textarea id="content" name="content" required placeholder="Vad vill ni berätta för föreningen?" />
          </div>
          <div className="field">
            <label htmlFor="expiration">Visas till och med</label>
            <input id="expiration" name="expiration" type="date" />
            <span className="help">Lämna tomt om anslaget ska ligga kvar.</span>
          </div>
          <div className="field checkbox">
            <input id="pin" name="pin" type="checkbox" />
            <label htmlFor="pin">Fästnåla högst upp (ersätter nuvarande fastnålade anslag)</label>
          </div>
          <div className="btn-row">
            <button type="submit" className="btn" disabled={!scope.communityId}>
              <Icon name="megaphone" size={17} />
              Publicera
            </button>
          </div>
        </form>
        </div>
      </details>

      {pinned && (
        <div className="section">
          <h2>
            <span className="mark">
            <Icon name="pin" size={16} />
          </span>
            Fastnålat
          </h2>
          <p className="hint">Visas högst upp i appen för alla i föreningen.</p>
          <ul className="stack">
            <AnnouncementRow row={pinned} scope={scope} isSuper={user.isSuperAdmin} />
          </ul>
        </div>
      )}

      <div className="section">
        <h2>
          <span className="mark">
            <Icon name="megaphone" size={16} />
          </span>
          Aktiva anslag
        </h2>
        {active.length === 0 ? (
          <div className="empty">Inga aktiva anslag.</div>
        ) : (
          <ul className="stack">
            {active.map((row) => (
              <AnnouncementRow key={row.id} row={row} scope={scope} isSuper={user.isSuperAdmin} />
            ))}
          </ul>
        )}
      </div>

      {expired.length > 0 && (
        <div className="section">
          <h2>
            <span className="mark">
            <Icon name="clock" size={16} />
          </span>
            Utgångna
          </h2>
          <p className="hint">Syns inte längre i appen, men ligger kvar här tills de tas bort.</p>
          <ul className="stack">
            {expired.map((row) => (
              <AnnouncementRow key={row.id} row={row} scope={scope} isSuper={user.isSuperAdmin} />
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function AnnouncementRow({
  row,
  scope,
  isSuper,
}: {
  row: Row;
  scope: Awaited<ReturnType<typeof resolveScope>>;
  isSuper: boolean;
}) {
  const href =
    isSuper && scope.communityId
      ? `/anslag/${row.id}?forening=${scope.communityId}`
      : `/anslag/${row.id}`;
  const expired = hasExpired(row.expiration_date);

  return (
    <li className={`tile${row.pin ? " accent-green" : ""}`}>
      <span className={`lead ${row.pin ? "cream" : expired ? "grey" : ""}`} aria-hidden="true">
        <Icon name={row.pin ? "pin" : expired ? "clock" : "megaphone"} size={19} />
      </span>
      <div className="grow">
        <div className="title">
          <Link href={href} style={{ color: "inherit", textDecoration: "none" }}>
            {row.headline ?? preview(row.content, 60) ?? "Anslag"}
          </Link>
          {row.pin && <span className="badge pin">Fastnålat</span>}
          {expired && (
            <span className="badge grey">
              <Icon name="clock" />
              Utgånget
            </span>
          )}
        </div>
        <div className="sub">{preview(row.content, 150)}</div>
        <div className="meta">
          <Icon name="users" size={14} />
          {row.author?.full_name ?? "Okänd"}
          <span aria-hidden="true">·</span>
          {formatDateTime(row.created_at)}
          {row.expiration_date && (
            <>
              <span aria-hidden="true">·</span>
              <Icon name="clock" size={14} />
              till {formatDate(row.expiration_date)}
            </>
          )}
        </div>
      </div>
      <div className="actions">
        <form action={setAnnouncementPin}>
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="pin" value={row.pin ? "false" : "true"} />
          {isSuper && scope.communityId && (
            <input type="hidden" name="forening" value={scope.communityId} />
          )}
          <button type="submit" className="btn secondary small" title={row.pin ? "Lösgör" : "Fästnåla"}>
            <Icon name={row.pin ? "pin-off" : "pin"} />
            {row.pin ? "Lösgör" : "Fästnåla"}
          </button>
        </form>
        <Link className="btn secondary small" href={href}>
          <Icon name="pencil" />
          Ändra
        </Link>
      </div>
    </li>
  );
}
