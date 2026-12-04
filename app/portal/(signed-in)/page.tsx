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
        <Link className="card" href={withScope("/medlemmar", scope, user)}>
          <h2>Medlemmar</h2>
          <div className="value">{members.count ?? "—"}</div>
          <p>
            {waitingMembers > 0
              ? `${waitingMembers} väntar på beslut`
              : "Inga beslut att fatta"}
          </p>
        </Link>

        <Link className="card" href={withScope("/anslag", scope, user)}>
          <h2>Anslag</h2>
          <div className="value">{announcements.count ?? "—"}</div>
          <p>Publicerade anslag</p>
        </Link>

        <Link className="card" href={withScope("/arenden", scope, user)}>
          <h2>Olösta ärenden</h2>
          <div className="value">{openReports.count ?? "—"}</div>
          <p>Ärenden utan lösningsdatum</p>
        </Link>

        <Link className="card" href="/chattar">
          <h2>Chattar</h2>
          <div className="value">→</div>
          <p>Dina trådar och svar</p>
        </Link>

        {user.isSuperAdmin && (
          <Link className="card" href="/foreningar">
            <h2>Föreningar</h2>
            <div className="value">{communities.count ?? "—"}</div>
            <p>Totalt på plattformen</p>
          </Link>
        )}
      </div>

      <div className="section">
        <h2>Senaste olösta ärenden</h2>
        <p className="hint">De fem nyaste som ingen har stängt än.</p>
        {recent.length === 0 ? (
          <div className="empty">Inga olösta ärenden. </div>
        ) : (
          <div className="panel">
            <ul className="rows">
              {recent.map((report) => {
                const status = statusOf(report.status);
                return (
                  <li key={report.id}>
                    <Link className="row" href={withScope(`/arenden/${report.id}`, scope, user)}>
                      <div className="grow">
                        <div className="title">
                          {preview(report.title, 70)}
                          <span className={`badge ${status.tone}`}>{status.label}</span>
                          {!report.admin_id && <span className="badge amber">Obemannat</span>}
                        </div>
                      </div>
                      <span className="when">{formatWhen(report.created_at)}</span>
                      <span className="chev">›</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
