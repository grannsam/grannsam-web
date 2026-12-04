import Link from "next/link";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, type Scope } from "@/lib/portal/scope";
import { formatWhen, preview } from "@/lib/portal/format";
import { Alert } from "../Alert";
import { CommunityPicker } from "../CommunityPicker";
import { isOpen, statusOf } from "./status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ärenden" };

interface Report {
  id: string;
  title: string;
  description: string | null;
  status: string | null;
  location: string | null;
  created_at: string | null;
  admin_id: string | null;
  images: unknown;
  reporter: { full_name: string | null } | null;
  admin: { full_name: string | null } | null;
}

export default async function ArendenPage({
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
        .from("reports")
        .select(
          `id, title, description, status, location, created_at, admin_id, images,
           reporter:user_id (full_name), admin:admin_id (full_name)`,
        )
        .eq("community_id", scope.communityId)
        .order("created_at", { ascending: false })
    : { data: [], error: null };

  if (error) console.error("[portal] could not read reports:", error);
  const reports = (data ?? []) as unknown as Report[];

  const unclaimed = reports.filter((r) => isOpen(r.status) && !r.admin_id);
  const mine = reports.filter((r) => isOpen(r.status) && r.admin_id === user.id);
  const others = reports.filter((r) => isOpen(r.status) && r.admin_id && r.admin_id !== user.id);
  const closed = reports.filter((r) => !isOpen(r.status));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Ärenden</h1>
          <p className="lede">
            Felanmälningar och rapporter från {scope.communityName ?? "föreningen"}.
          </p>
        </div>
        <CommunityPicker scope={scope} action="/arenden" />
      </div>

      <Alert searchParams={params} />

      <Group title="Obemannade" hint="Ingen har tagit dessa än." reports={unclaimed} scope={scope} isSuper={user.isSuperAdmin} empty="Inga obemannade ärenden." />
      <Group title="Mina ärenden" hint="Ärenden du har tagit och som inte är avslutade." reports={mine} scope={scope} isSuper={user.isSuperAdmin} empty="Du har inga pågående ärenden." />
      {others.length > 0 && (
        <Group title="Andra administratörer" hint="Pågår, men någon annan i styrelsen äger dem." reports={others} scope={scope} isSuper={user.isSuperAdmin} empty="" />
      )}
      {closed.length > 0 && (
        <Group title="Avslutade" hint="Lösta och avskrivna ärenden." reports={closed} scope={scope} isSuper={user.isSuperAdmin} empty="" />
      )}
    </>
  );
}

function Group({
  title,
  hint,
  reports,
  scope,
  isSuper,
  empty,
}: {
  title: string;
  hint: string;
  reports: Report[];
  scope: Scope;
  isSuper: boolean;
  empty: string;
}) {
  return (
    <div className="section">
      <h2>
        {title} {reports.length > 0 && <span className="badge grey">{reports.length}</span>}
      </h2>
      <p className="hint">{hint}</p>
      {reports.length === 0 ? (
        <div className="empty">{empty}</div>
      ) : (
        <div className="panel">
          <ul className="rows">
            {reports.map((report) => {
              const status = statusOf(report.status);
              const imageCount = Array.isArray(report.images) ? report.images.length : 0;
              return (
                <li key={report.id}>
                  <Link
                    className="row"
                    href={
                      isSuper && scope.communityId
                        ? `/arenden/${report.id}?forening=${scope.communityId}`
                        : `/arenden/${report.id}`
                    }
                  >
                    <div className="grow">
                      <div className="title">
                        {report.title}
                        <span className={`badge ${status.tone}`}>{status.label}</span>
                        {imageCount > 0 && <span className="badge grey">{imageCount} bild{imageCount === 1 ? "" : "er"}</span>}
                      </div>
                      <div className="sub">{preview(report.description, 110) || "Ingen beskrivning"}</div>
                      <div className="sub">
                        {report.reporter?.full_name ?? "Okänd"}
                        {report.location ? ` · ${report.location}` : ""}
                        {report.admin?.full_name ? ` · hanteras av ${report.admin.full_name}` : ""}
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
  );
}
