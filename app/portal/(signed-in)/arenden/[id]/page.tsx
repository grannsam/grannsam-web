import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, withScope } from "@/lib/portal/scope";
import { formatDateTime } from "@/lib/portal/format";
import { signStored } from "@/lib/portal/storage";
import { Alert } from "../../Alert";
import { Avatar, Icon } from "../../Icon";
import { Empty, Section } from "../../Section";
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
       reporter:user_id (full_name, avatar_url, is_admin),
       admin:admin_id (full_name, avatar_url)`,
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
    reporter: { full_name: string | null; avatar_url: string | null; is_admin: boolean | null } | null;
    admin: { full_name: string | null; avatar_url: string | null } | null;
  };

  const status = statusOf(report.status);
  const open = isOpen(report.status);
  const mine = report.admin_id === user.id;

  // Report images live in the private `reports` bucket as storage paths — exactly what the app's
  // useSignedImageUrls('reports', images) reads. Signing happens as the signed-in admin, so if
  // storage policy says no the URL simply does not appear; the count still does, which is more
  // honest than a row of broken images.
  const paths = Array.isArray(report.images)
    ? (report.images as unknown[]).filter((p): p is string => typeof p === "string")
    : [];
  let signedImages: { path: string; url: string }[] = [];
  if (paths.length > 0) {
    const { data: urls, error: signError } = await supabase.storage
      .from("reports")
      .createSignedUrls(paths, 600);
    if (signError) console.error("[portal] could not sign report images:", signError);
    signedImages = (urls ?? [])
      .filter((u) => u.signedUrl)
      .map((u) => ({ path: u.path ?? "", url: u.signedUrl as string }));
  }

  const avatars = await signStored("avatars", [
    report.reporter?.avatar_url,
    report.admin?.avatar_url,
  ]);
  const face = (value: string | null | undefined) => (value ? (avatars.get(value) ?? null) : null);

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
        <Icon name="back" size={16} />
        Alla ärenden
      </Link>

      <div className="page-head">
        <div style={{ display: "flex", gap: 16, alignItems: "center", minWidth: 0 }}>
          <Avatar
            name={report.reporter?.full_name ?? null}
            src={face(report.reporter?.avatar_url)}
            size={58}
            admin={Boolean(report.reporter?.is_admin)}
          />
          <div style={{ minWidth: 0 }}>
            <h1>{report.title}</h1>
            <p className="lede">
              <span className={`badge ${status.tone}`}>{status.label}</span>
              <span>
                {report.reporter?.full_name ?? "Okänd"} · {formatDateTime(report.created_at)}
              </span>
            </p>
          </div>
        </div>
      </div>

      <Alert searchParams={query} />

      {/* The description IS the report, so it gets the surface to itself rather than a cell in a
          table of labels. */}
      <div className="panel pad">
        <p className="prose" style={{ margin: 0 }}>
          {report.description || "Ingen beskrivning lämnades."}
        </p>
      </div>

      <Section icon="clipboard" title="Om ärendet">
        <div className="panel pad">
          <dl className="facts">
            <div>
              <dt>
                <Icon name="map-pin" size={14} />
                Plats
              </dt>
              <dd>{report.location || "—"}</dd>
            </div>

            <div>
              <dt>
                <Icon name="shield" size={14} />
                Hanteras av
              </dt>
              <dd style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {report.admin ? (
                  <>
                    <Avatar
                      name={report.admin.full_name}
                      src={face(report.admin.avatar_url)}
                      size={26}
                      admin
                    />
                    {report.admin.full_name ?? "En administratör"}
                  </>
                ) : (
                  "Ingen än"
                )}
              </dd>
            </div>

            {report.admin_accepted_at && (
              <div>
                <dt>
                  <Icon name="clock" size={14} />
                  Taget
                </dt>
                <dd>{formatDateTime(report.admin_accepted_at)}</dd>
              </div>
            )}

            {report.resolved_at && (
              <div>
                <dt>
                  <Icon name="check" size={14} />
                  Avslutat
                </dt>
                <dd>{formatDateTime(report.resolved_at)}</dd>
              </div>
            )}

            {(report.engagement_id || report.post_id) && (
              <div>
                <dt>Gäller</dt>
                <dd>{report.engagement_id ? "En aktivitet" : "Ett inlägg"} i appen</dd>
              </div>
            )}

            {chat?.id && (
              <div>
                <dt>
                  <Icon name="chat" size={14} />
                  Chatt
                </dt>
                <dd>
                  <Link href={withScope(`/chattar/${chat.id}`, scope, user)}>
                    Öppna ärendechatten
                  </Link>
                </dd>
              </div>
            )}
          </dl>
        </div>
      </Section>

      {paths.length > 0 && (
        <Section icon="image" title="Bilder" count={paths.length}>
          {signedImages.length === 0 ? (
            <Empty icon="image">Bilderna kunde inte visas här. De syns i appen.</Empty>
          ) : (
            <div className="gallery">
              {signedImages.map((image) => (
                <a key={image.path} href={image.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a signed, short-lived
                      Supabase URL cannot be optimised by next/image without allow-listing a host
                      that changes per project, and these are seen by a handful of admins. */}
                  <img src={image.url} alt="Bild från anmälan" />
                </a>
              ))}
            </div>
          )}
        </Section>
      )}

      <Section
        icon="refresh"
        title="Åtgärder"
        hint="Samma steg som i appen, och allt syns för den som anmälde."
      >
        <div className="btn-row">
          {open && !mine && (
            <form action={takeReport}>
              {idField}
              {scopeField}
              <button type="submit" className="btn">
                <Icon name="shield" size={17} />
                {report.admin_id ? "Ta över ärendet" : "Ta ärendet"}
              </button>
            </form>
          )}
          {open && (
            <>
              <form action={resolveReport}>
                {idField}
                {scopeField}
                <button type="submit" className="btn">
                  <Icon name="check" size={17} />
                  Markera som löst
                </button>
              </form>
              <form action={putDownReport}>
                {idField}
                {scopeField}
                <button type="submit" className="btn secondary">
                  <Icon name="cross" size={17} />
                  Skriv av
                </button>
              </form>
            </>
          )}
          {!open && (
            <form action={reopenReport}>
              {idField}
              {scopeField}
              <button type="submit" className="btn secondary">
                <Icon name="refresh" size={17} />
                Öppna igen
              </button>
            </form>
          )}
        </div>
      </Section>
    </>
  );
}
