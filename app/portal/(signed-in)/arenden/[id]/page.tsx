import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, withScope } from "@/lib/portal/scope";
import { formatDateTime } from "@/lib/portal/format";
import { Alert } from "../../Alert";
import { putDownReport, reopenReport, resolveReport, takeReport } from "../actions";
import { isOpen, statusOf } from "../status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ärende" };

export default async function ReportDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const user = await requirePortalUser();
  const scope = await resolveScope(user, query);
  const supabase = await portalSupabase();

  const { data, error } = await supabase
    .from("reports")
    .select(
      `id, title, description, status, location, images, created_at, updated_at,
       admin_id, admin_accepted_at, resolved_at, engagement_id, post_id,
       reporter:user_id (full_name), admin:admin_id (full_name)`,
    )
    .eq("id", id)
    .maybeSingle();

  if (error) console.error("[portal] could not read the report:", error);
  if (!data) notFound();

  const report = data as unknown as {
    id: string;
    title: string;
    description: string | null;
    status: string | null;
    location: string | null;
    images: unknown;
    created_at: string | null;
    admin_id: string | null;
    admin_accepted_at: string | null;
    resolved_at: string | null;
    engagement_id: string | null;
    post_id: string | null;
    reporter: { full_name: string | null } | null;
    admin: { full_name: string | null } | null;
  };

  const status = statusOf(report.status);
  const open = isOpen(report.status);
  const mine = report.admin_id === user.id;

  // Report images live in the private `reports` bucket as storage paths — exactly what the app's
  // useSignedImageUrls('reports', images) reads. Signing happens as the signed-in admin, so if
  // storage policy says no the URL simply does not appear; the count still does, which is more
  // honest than a row of broken images.
  const paths = Array.isArray(report.images) ? (report.images as unknown[]).filter((p): p is string => typeof p === "string") : [];
  let signed: { path: string; url: string }[] = [];
  if (paths.length > 0) {
    const { data: urls, error: signError } = await supabase.storage
      .from("reports")
      .createSignedUrls(paths, 600);
    if (signError) console.error("[portal] could not sign report images:", signError);
    signed = (urls ?? [])
      .filter((u) => u.signedUrl)
      .map((u) => ({ path: u.path ?? "", url: u.signedUrl as string }));
  }

  // The report's support chat, created by the create_chat_for_report trigger. Linking to it saves
  // an admin hunting for the thread in Chattar; missing is normal for older reports.
  const { data: chat } = await supabase
    .from("chats")
    .select("id")
    .eq("context_type", "support")
    .eq("context_id", report.id)
    .maybeSingle();

  const idField = <input type="hidden" name="id" value={report.id} />;
  const scopeField =
    user.isSuperAdmin && scope.communityId ? (
      <input type="hidden" name="forening" value={scope.communityId} />
    ) : null;

  return (
    <>
      <Link className="back-link" href={withScope("/arenden", scope, user)}>
        ← Alla ärenden
      </Link>

      <div className="page-head">
        <div>
          <h1>{report.title}</h1>
          <p className="lede">
            <span className={`badge ${status.tone}`}>{status.label}</span>{" "}
            Anmält av {report.reporter?.full_name ?? "okänd"} den {formatDateTime(report.created_at)}.
          </p>
        </div>
      </div>

      <Alert searchParams={query} />

      <div className="panel form-card">
        <dl className="facts">
          <dt>Beskrivning</dt>
          <dd className="prose">{report.description || "—"}</dd>

          <dt>Plats</dt>
          <dd>{report.location || "—"}</dd>

          <dt>Hanteras av</dt>
          <dd>
            {report.admin?.full_name ?? "Ingen än"}
            {report.admin_accepted_at ? ` · taget ${formatDateTime(report.admin_accepted_at)}` : ""}
          </dd>

          {report.resolved_at && (
            <>
              <dt>Avslutat</dt>
              <dd>{formatDateTime(report.resolved_at)}</dd>
            </>
          )}

          {(report.engagement_id || report.post_id) && (
            <>
              <dt>Gäller</dt>
              <dd>{report.engagement_id ? "En aktivitet" : "Ett inlägg"} i appen</dd>
            </>
          )}

          {chat?.id && (
            <>
              <dt>Chatt</dt>
              <dd>
                <Link href={withScope(`/chattar/${chat.id}`, scope, user)}>
                  Öppna ärendechatten
                </Link>
              </dd>
            </>
          )}
        </dl>
      </div>

      {paths.length > 0 && (
        <div className="section">
          <h2>Bilder ({paths.length})</h2>
          {signed.length === 0 ? (
            <div className="empty">Bilderna kunde inte visas här. De syns i appen.</div>
          ) : (
            <div className="cards">
              {signed.map((image) => (
                <a key={image.path} href={image.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a signed, short-lived
                      Supabase URL cannot be optimised by next/image without allow-listing a host
                      that changes per project, and these are seen by a handful of admins. */}
                  <img
                    src={image.url}
                    alt="Bild från anmälan"
                    style={{ width: "100%", borderRadius: "var(--radius)", border: "1px solid var(--line)" }}
                  />
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="section">
        <h2>Åtgärder</h2>
        <p className="hint">
          Samma steg som i appen: ta ärendet, lös det, eller skriv av det om det inte är något att
          göra. Allt syns för den som anmälde.
        </p>
        <div className="btn-row">
          {open && !mine && (
            <form action={takeReport}>
              {idField}
              {scopeField}
              <button type="submit" className="btn">
                {report.admin_id ? "Ta över ärendet" : "Ta ärendet"}
              </button>
            </form>
          )}
          {open && (
            <>
              <form action={resolveReport}>
                {idField}
                {scopeField}
                <button type="submit" className="btn">Markera som löst</button>
              </form>
              <form action={putDownReport}>
                {idField}
                {scopeField}
                <button type="submit" className="btn secondary">Skriv av</button>
              </form>
            </>
          )}
          {!open && (
            <form action={reopenReport}>
              {idField}
              {scopeField}
              <button type="submit" className="btn secondary">Öppna igen</button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
