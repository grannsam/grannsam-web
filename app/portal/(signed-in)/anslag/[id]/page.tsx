import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, withScope } from "@/lib/portal/scope";
import { formatDateTime } from "@/lib/portal/format";
import { Alert } from "../../Alert";
import { Icon } from "../../Icon";
import { deleteAnnouncement, updateAnnouncement } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ändra anslag" };

/** A stored timestamp back to the `YYYY-MM-DD` an `<input type="date">` will accept. */
function toDateInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Stockholm",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(date)
    .replace(/\//g, "-");
}

export default async function AnslagDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id: rawId } = await params;
  const query = await searchParams;
  const user = await requirePortalUser();
  const scope = await resolveScope(user, query);

  const id = Number(rawId);
  if (!Number.isFinite(id)) notFound();

  const supabase = await portalSupabase();
  const { data, error } = await supabase
    .from("announcements")
    .select("id, created_at, content, headline, pin, expiration_date, community_id, author:created_by (full_name)")
    .eq("id", id)
    .maybeSingle();

  if (error) console.error("[portal] could not read the announcement:", error);
  // No row means RLS did not show it. Same answer as a missing one, on purpose: whether an
  // announcement exists in another förening is not something to leak through a 403 vs 404.
  if (!data) notFound();

  const row = data as unknown as {
    id: number;
    created_at: string;
    content: string;
    headline: string | null;
    pin: boolean;
    expiration_date: string | null;
    author: { full_name: string | null } | null;
  };

  return (
    <>
      <Link className="back-link" href={withScope("/anslag", scope, user)}>
        <Icon name="back" size={16} />
        Alla anslag
      </Link>
      <h1>Ändra anslag</h1>
      <p className="lede">
        Skapat av {row.author?.full_name ?? "okänd"} den {formatDateTime(row.created_at)}.
      </p>

      <Alert searchParams={query} />

      <div className="panel pad">
        <form action={updateAnnouncement} className="form">
          <input type="hidden" name="id" value={row.id} />
          {user.isSuperAdmin && scope.communityId && (
            <input type="hidden" name="forening" value={scope.communityId} />
          )}
          <div className="field">
            <label htmlFor="headline">Rubrik</label>
            <input id="headline" name="headline" type="text" maxLength={120} defaultValue={row.headline ?? ""} />
          </div>
          <div className="field">
            <label htmlFor="content">Text</label>
            <textarea id="content" name="content" required defaultValue={row.content} />
          </div>
          <div className="field">
            <label htmlFor="expiration">Visas till och med</label>
            <input id="expiration" name="expiration" type="date" defaultValue={toDateInput(row.expiration_date)} />
            <span className="help">Lämna tomt om anslaget ska ligga kvar.</span>
          </div>
          <div className="btn-row">
            <button type="submit" className="btn">
              <Icon name="check" size={17} />
              Spara
            </button>
            <Link className="btn secondary" href={withScope("/anslag", scope, user)}>Avbryt</Link>
          </div>
        </form>
      </div>

      <div className="section">
        <h2>
          <span className="mark">
            <Icon name="trash" size={16} />
          </span>
          Ta bort
        </h2>
        <p className="hint">
          Anslaget försvinner för alla i föreningen. Det går inte att ångra.
        </p>
        <form action={deleteAnnouncement}>
          <input type="hidden" name="id" value={row.id} />
          {user.isSuperAdmin && scope.communityId && (
            <input type="hidden" name="forening" value={scope.communityId} />
          )}
          <button type="submit" className="btn destructive">
            <Icon name="trash" size={17} />
            Ta bort anslaget
          </button>
        </form>
      </div>
    </>
  );
}
