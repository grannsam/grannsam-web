/**
 * Portal home.
 *
 * Read-only, as asked — nothing here changes anything. But not inert: every tile links to the page
 * that acts on it, and the first section is whatever is actually waiting for a human. An overview
 * that only displays totals makes an admin read numbers and then go hunting.
 *
 * The numbers come from the same RLS-governed tables the app reads, through the signed-in user's
 * session, so a BRF admin sees their own förening and a super admin sees the one they picked.
 * Nothing is cached: an admin acting on a stale count is worse than one waiting 200 ms.
 */
import Link from "next/link";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, withScope } from "@/lib/portal/scope";
import { formatWhen, preview } from "@/lib/portal/format";
import { Alert } from "./Alert";
import { CommunityPicker } from "./CommunityPicker";
import { Icon } from "./Icon";
import { statusOf } from "./arenden/status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hem" };

export default async function PortalHome({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requirePortalUser();
  const scope = await resolveScope(user, params);
  const supabase = await portalSupabase();
  const communityId = scope.communityId;

  const [members, pendingMembers, announcements, openReports, communities, latestReports] =
    await Promise.all([
      communityId
        ? supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .eq("community_id", communityId)
            .is("deleted_at", null)
        : Promise.resolve({ count: null }),
      communityId
        ? supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .eq("community_id", communityId)
            .is("deleted_at", null)
            .is("admin_confirmation_result", null)
        : Promise.resolve({ count: null }),
      communityId
        ? supabase
            .from("announcements")
            .select("id", { count: "exact", head: true })
            .eq("community_id", communityId)
        : Promise.resolve({ count: null }),
      communityId
        ? supabase
            .from("reports")
            .select("id", { count: "exact", head: true })
            .eq("community_id", communityId)
            .is("resolved_at", null)
        : Promise.resolve({ count: null }),
      user.isSuperAdmin
        ? supabase.from("communities").select("id", { count: "exact", head: true })
        : Promise.resolve({ count: null }),
      communityId
        ? supabase
            .from("reports")
            .select("id, title, status, created_at, admin_id")
            .eq("community_id", communityId)
            .is("resolved_at", null)
            .order("created_at", { ascending: false })
            .limit(5)
        : Promise.resolve({ data: [] }),
    ]);

  const recent = ((latestReports as { data?: unknown }).data ?? []) as {
    id: string;
    title: string;
    status: string | null;
    created_at: string | null;
    admin_id: string | null;
  }[];

  const greetingName = user.fullName?.split(" ")[0] ?? null;
  const waitingMembers = pendingMembers.count ?? 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{greetingName ? `Hej ${greetingName}` : "Hej"}</h1>
          <p className="lede">
            {user.isSuperAdmin
              ? `Inloggad som superadmin. Visar ${scope.communityName ?? "ingen förening"}.`
              : `Du administrerar ${scope.communityName ?? "din förening"}.`}
          </p>
        </div>
        <CommunityPicker scope={scope} action="/" />
      </div>

      <Alert searchParams={params} />

      <div className="cards">
        <Tile
          href={withScope("/medlemmar", scope, user)}
          icon="users"
          title="Medlemmar"
          value={members.count}
          note={waitingMembers > 0 ? `${waitingMembers} väntar på beslut` : "Inga beslut att fatta"}
        />
        <Tile
          href={withScope("/anslag", scope, user)}
          icon="megaphone"
          title="Anslag"
          value={announcements.count}
          note="Publicerade anslag"
        />
        <Tile
          href={withScope("/arenden", scope, user)}
          icon="clipboard"
          title="Olösta ärenden"
          value={openReports.count}
          note="Ärenden utan lösningsdatum"
        />
        {user.isSuperAdmin && (
          <Tile
            href="/foreningar"
            icon="building"
            title="Föreningar"
            value={communities.count}
            note="Totalt på plattformen"
          />
        )}
      </div>

      <div className="section">
        <h2>
          <span className="mark">
            <Icon name="clipboard" size={16} />
          </span>
          Senaste olösta ärenden
        </h2>
        <p className="hint">De fem nyaste som ingen har stängt än.</p>
        {recent.length === 0 ? (
          <div className="empty">Inga olösta ärenden just nu.</div>
        ) : (
          <ul className="stack">
            {recent.map((report) => {
              const status = statusOf(report.status);
              return (
                <li key={report.id}>
                  <Link
                    className={`tile${report.admin_id ? "" : " accent-amber"}`}
                    href={withScope(`/arenden/${report.id}`, scope, user)}
                  >
                    <span className={`lead ${report.admin_id ? "" : "amber"}`} aria-hidden="true">
                      <Icon name="clipboard" size={19} />
                    </span>
                    <div className="grow">
                      <div className="title">
                        {preview(report.title, 70)}
                        <span className={`badge ${status.tone}`}>{status.label}</span>
                        {!report.admin_id && (
                          <span className="badge amber">
                            <Icon name="clock" />
                            Obemannat
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="when">{formatWhen(report.created_at)}</span>
                    <span className="chev">
                      <Icon name="chevron" size={20} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

function Tile({
  href,
  icon,
  title,
  value,
  note,
}: {
  href: string;
  icon: string;
  title: string;
  value: number | null | undefined;
  note: string;
}) {
  return (
    <Link className="card" href={href}>
      <div className="head">
        <Icon name={icon} size={17} />
        <h2>{title}</h2>
      </div>
      <div className="value">{value ?? "—"}</div>
      <p>{note}</p>
    </Link>
  );
}
