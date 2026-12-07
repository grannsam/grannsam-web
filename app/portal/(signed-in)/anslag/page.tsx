import Link from "next/link";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope } from "@/lib/portal/scope";
import { formatDate, formatDateTime, hasExpired, preview } from "@/lib/portal/format";
import { signStored } from "@/lib/portal/storage";
import { Alert } from "../Alert";
import { CommunityPicker } from "../CommunityPicker";
import { Avatar, Icon } from "../Icon";
import { Empty, Section } from "../Section";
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
  author: { full_name: string | null; avatar_url: string | null; is_admin: boolean | null } | null;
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
        .select(
          `id, created_at, content, headline, pin, expiration_date, created_by,
           author:created_by (full_name, avatar_url, is_admin)`,
        )
        .eq("community_id", scope.communityId)
        .order("created_at", { ascending: false })
    : { data: [], error: null };

  if (error) console.error("[portal] could not read announcements:", error);
  const rows = (data ?? []) as unknown as Row[];

  const pinned = rows.find((r) => r.pin) ?? null;
  const active = rows.filter((r) => !r.pin && !hasExpired(r.expiration_date));
  const expired = rows.filter((r) => !r.pin && hasExpired(r.expiration_date));

  // An anslag has an author and the app shows that author's face on every post it renders, so the
  // portal does too. One signing request for the whole page — see lib/portal/storage.ts.
  const avatars = await signStored("avatars", rows.map((row) => row.author?.avatar_url));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Anslag</h1>
          <p className="lede">Anslagstavlan för {scope.communityName ?? "föreningen"}.</p>
        </div>
        <CommunityPicker scope={scope} action="/anslag" />
      </div>

      <Alert searchParams={params} />

      {/* A disclosure, not a form at the top of the page. An admin comes here far more often to
          look at the notice board than to write to it, and a page that opens with an empty textarea
          reads as a form with a list attached rather than a notice board you can add to. */}
      <details className="disclosure">
        <summary>
          <span className="marker" aria-hidden="true">
            <Icon name="plus" size={17} />
          </span>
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
              <textarea
                id="content"
                name="content"
                required
                placeholder="Vad vill ni berätta för föreningen?"
              />
            </div>
            <div className="field">
              <label htmlFor="expiration">Visas till och med</label>
              <input id="expiration" name="expiration" type="date" />
              <span className="help">Lämna tomt om anslaget ska ligga kvar.</span>
            </div>
            <div className="field checkbox">
              <input id="pin" name="pin" type="checkbox" />
              <label htmlFor="pin">Fästnåla högst upp (ersätter nuvarande fastnålat anslag)</label>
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
        <Section
          icon="pin"
          title="Fastnålat"
          /* Pinning decides position, "Visas till och med" decides whether it is shown at all — and
           * the app honours the expiry for a pinned anslag like any other. So this hint cannot
           * promise the top of the app unconditionally: once the date has passed the anslag is
           * pinned to a place nobody can see. The row itself already carries the Utgånget badge. */
          hint={
            hasExpired(pinned.expiration_date)
              ? "Utgånget — visas inte längre i appen, trots att det är fastnålat."
              : "Ligger högst upp i appen för alla i föreningen."
          }
        >
          <ul className="stack">
            <AnnouncementRow row={pinned} scope={scope} isSuper={user.isSuperAdmin} avatars={avatars} />
          </ul>
        </Section>
      )}

      <Section icon="megaphone" title="Aktiva" count={active.length}>
        {active.length === 0 ? (
          <Empty icon="megaphone">Inga aktiva anslag.</Empty>
        ) : (
          <ul className="stack">
            {active.map((row) => (
              <AnnouncementRow
                key={row.id}
                row={row}
                scope={scope}
                isSuper={user.isSuperAdmin}
                avatars={avatars}
              />
            ))}
          </ul>
        )}
      </Section>

      {expired.length > 0 && (
        <Section
          icon="clock"
          title="Utgångna"
          count={expired.length}
          hint="Syns inte längre i appen, men ligger kvar här tills de tas bort."
        >
          <ul className="stack">
            {expired.map((row) => (
              <AnnouncementRow
                key={row.id}
                row={row}
                scope={scope}
                isSuper={user.isSuperAdmin}
                avatars={avatars}
              />
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function AnnouncementRow({
  row,
  scope,
  isSuper,
  avatars,
}: {
  row: Row;
  scope: Awaited<ReturnType<typeof resolveScope>>;
  isSuper: boolean;
  avatars: Map<string, string>;
}) {
  const href =
    isSuper && scope.communityId
      ? `/anslag/${row.id}?forening=${scope.communityId}`
      : `/anslag/${row.id}`;
  const expired = hasExpired(row.expiration_date);

  return (
    <li className={`tile${row.pin ? " accent-green" : ""}`}>
      <Avatar
        name={row.author?.full_name ?? null}
        src={row.author?.avatar_url ? (avatars.get(row.author.avatar_url) ?? null) : null}
        admin={Boolean(row.author?.is_admin)}
      />
      <div className="grow">
        <div className="title">
          <Link href={href}>{row.headline ?? preview(row.content, 60) ?? "Anslag"}</Link>
          {row.pin && (
            <span className="badge pin">
              <Icon name="pin" />
              Fastnålat
            </span>
          )}
          {expired && <span className="badge grey">Utgånget</span>}
        </div>
        <div className="sub clamp">{preview(row.content, 150)}</div>
        <div className="meta">
          {row.author?.full_name ?? "Okänd"}
          <span className="dot" aria-hidden="true">
            ·
          </span>
          {formatDateTime(row.created_at)}
          {row.expiration_date && (
            <>
              <span className="dot" aria-hidden="true">
                ·
              </span>
              till {formatDate(row.expiration_date)}
            </>
          )}
        </div>
      </div>
      {/* Icon-only, with the label in `title`: two full buttons per row across a long board was
          more words than the anslag themselves. */}
      <div className="actions">
        <form action={setAnnouncementPin}>
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="pin" value={row.pin ? "false" : "true"} />
          {isSuper && scope.communityId && (
            <input type="hidden" name="forening" value={scope.communityId} />
          )}
          <button
            type="submit"
            className="btn secondary small icon"
            title={row.pin ? "Lösgör anslaget" : "Fästnåla anslaget högst upp"}
            aria-label={row.pin ? "Lösgör anslaget" : "Fästnåla anslaget högst upp"}
          >
            <Icon name={row.pin ? "pin-off" : "pin"} />
          </button>
        </form>
        <Link className="btn secondary small icon" href={href} title="Ändra anslaget" aria-label="Ändra anslaget">
          <Icon name="pencil" />
        </Link>
      </div>
    </li>
  );
}
