import Link from "next/link";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, type Scope } from "@/lib/portal/scope";
import { formatWhen, preview } from "@/lib/portal/format";
import { signStored } from "@/lib/portal/storage";
import { Alert } from "../Alert";
import { CommunityPicker } from "../CommunityPicker";
import { Avatar, Icon } from "../Icon";
import { Empty, Section } from "../Section";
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
  reporter: { full_name: string | null; avatar_url: string | null; is_admin: boolean | null } | null;
  admin: { full_name: string | null; avatar_url: string | null } | null;
}

/** First stored image path, if any — the thumbnail that tells a flooded garage from a dead bulb. */
function firstImage(report: Report): string | null {
  if (!Array.isArray(report.images)) return null;
  const value = report.images.find((entry) => typeof entry === "string" && entry.length > 0);
  return typeof value === "string" ? value : null;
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
           reporter:user_id (full_name, avatar_url, is_admin),
           admin:admin_id (full_name, avatar_url)`,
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

  // Two buckets, two signing requests, both batched: faces from `avatars`, photographs of the
  // problem from `reports`.
  const [avatars, photos] = await Promise.all([
    signStored("avatars", [
      ...reports.map((r) => r.reporter?.avatar_url),
      ...reports.map((r) => r.admin?.avatar_url),
    ]),
    signStored("reports", reports.map(firstImage)),
  ]);

  const common = { scope, isSuper: user.isSuperAdmin, avatars, photos };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Ärenden</h1>
          <p className="lede">
            Felanmälningar från {scope.communityName ?? "föreningen"}.
          </p>
        </div>
        <CommunityPicker scope={scope} action="/arenden" />
      </div>

      <Alert searchParams={params} />

      <Group
        title="Obemannade"
        icon="clock"
        reports={unclaimed}
        empty="Inga obemannade ärenden."
        {...common}
      />
      <Group
        title="Mina ärenden"
        icon="clipboard"
        reports={mine}
        empty="Du har inga pågående ärenden."
        {...common}
      />
      {others.length > 0 && (
        <Group title="Andra i styrelsen" icon="users" reports={others} empty="" {...common} />
      )}
      {closed.length > 0 && (
        <Group title="Avslutade" icon="check" reports={closed} empty="" {...common} />
      )}
    </>
  );
}

function Group({
  title,
  icon,
  reports,
  scope,
  isSuper,
  avatars,
  photos,
  empty,
}: {
  title: string;
  icon: string;
  reports: Report[];
  scope: Scope;
  isSuper: boolean;
  avatars: Map<string, string>;
  photos: Map<string, string>;
  empty: string;
}) {
  return (
    <Section icon={icon} title={title} count={reports.length}>
      {reports.length === 0 ? (
        <Empty icon={icon}>{empty}</Empty>
      ) : (
        <ul className="stack">
          {reports.map((report) => {
            const status = statusOf(report.status);
            const image = firstImage(report);
            const thumb = image ? (photos.get(image) ?? null) : null;
            return (
              <li key={report.id}>
                <Link
                  className={`tile${isOpen(report.status) && !report.admin_id ? " accent-amber" : ""}`}
                  href={
                    isSuper && scope.communityId
                      ? `/arenden/${report.id}?forening=${scope.communityId}`
                      : `/arenden/${report.id}`
                  }
                >
                  {/* The reporter's own face, as on every post in the app's feed. A clipboard icon
                      on every row said nothing — the whole page is ärenden. */}
                  <Avatar
                    name={report.reporter?.full_name ?? null}
                    src={report.reporter?.avatar_url ? (avatars.get(report.reporter.avatar_url) ?? null) : null}
                    admin={Boolean(report.reporter?.is_admin)}
                  />
                  <div className="grow">
                    <div className="title">
                      {report.title}
                      <span className={`badge ${status.tone}`}>{status.label}</span>
                    </div>
                    <div className="sub clamp">
                      {preview(report.description, 130) || "Ingen beskrivning"}
                    </div>
                    <div className="meta">
                      {report.reporter?.full_name ?? "Okänd"}
                      {report.location && (
                        <>
                          <span className="dot" aria-hidden="true">
                            ·
                          </span>
                          <Icon name="map-pin" size={14} />
                          {report.location}
                        </>
                      )}
                    </div>
                  </div>
                  {thumb && (
                    /* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */
                    <img className="thumb" src={thumb} alt="" />
                  )}
                  <div className="rail">
                    <span className="when">{formatWhen(report.created_at)}</span>
                    {/* Who owns it, as a face — the app puts the same 20px admin avatar on the
                        right of its own report card. */}
                    {report.admin && (
                      <span title={`Hanteras av ${report.admin.full_name ?? "en administratör"}`}>
                        <Avatar
                          name={report.admin.full_name}
                          src={report.admin.avatar_url ? (avatars.get(report.admin.avatar_url) ?? null) : null}
                          size={24}
                          admin
                        />
                      </span>
                    )}
                  </div>
                  <span className="chev">
                    <Icon name="chevron" size={20} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
