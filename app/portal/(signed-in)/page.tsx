/**
 * Portal home — read-only, as asked.
 *
 * The numbers come from the same RLS-governed tables the app reads, through the signed-in user's
 * session, so a BRF admin sees their own förening and a superadmin sees whatever policy allows.
 * Nothing here is cached: these are live counts and an admin acting on a stale one is worse than an
 * admin waiting 200ms.
 */
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";

export const dynamic = "force-dynamic";

export const metadata = { title: "Hem" };

async function countsFor(communityId: string | null, isSuperAdmin: boolean) {
  const supabase = await portalSupabase();

  const [members, announcements, openReports, communities] = await Promise.all([
    communityId
      ? supabase
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("community_id", communityId)
          .is("deleted_at", null)
      : null,
    communityId
      ? supabase
          .from("announcements")
          .select("id", { count: "exact", head: true })
          .eq("community_id", communityId)
      : null,
    communityId
      ? supabase
          .from("reports")
          .select("id", { count: "exact", head: true })
          .eq("community_id", communityId)
          .is("resolved_at", null)
      : null,
    isSuperAdmin
      ? supabase.from("communities").select("id", { count: "exact", head: true })
      : null,
  ]);

  return {
    members: members?.count ?? null,
    announcements: announcements?.count ?? null,
    openReports: openReports?.count ?? null,
    communities: communities?.count ?? null,
  };
}

function Card({ title, value, note }: { title: string; value: number | null; note: string }) {
  return (
    <div className="card">
      <h2>{title}</h2>
      <div className="value">{value ?? "—"}</div>
      <p>{note}</p>
    </div>
  );
}

export default async function PortalHome() {
  const user = await requirePortalUser();
  const counts = await countsFor(user.communityId, user.isSuperAdmin);

  const greetingName = user.fullName?.split(" ")[0] ?? null;

  return (
    <>
      <h1>{greetingName ? `Hej ${greetingName}` : "Hej"}</h1>
      <p className="lede">
        {user.isSuperAdmin
          ? "Du är inloggad som superadmin."
          : `Du administrerar ${user.communityName ?? "din förening"}.`}
      </p>

      <div className="cards">
        <Card title="Medlemmar" value={counts.members} note="Aktiva konton i föreningen" />
        <Card title="Anslag" value={counts.announcements} note="Publicerade anslag" />
        <Card title="Olösta ärenden" value={counts.openReports} note="Ärenden utan lösningsdatum" />
        {user.isSuperAdmin && (
          <Card title="Föreningar" value={counts.communities} note="Totalt på plattformen" />
        )}
      </div>

      <div className="notice">
        <strong>Första versionen</strong>
        Inloggning, behörighet och översikt är på plats. Anslag, medlemmar, ärenden och chattar
        byggs härnäst — tills dess sköts de i appen.
      </div>
    </>
  );
}
