import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, withScope } from "@/lib/portal/scope";
import { formatDate, formatDateTime } from "@/lib/portal/format";
import { Alert } from "../../Alert";
import {
  approveMember,
  banMember,
  makeAdmin,
  rejectMember,
  removeAdmin,
  resetMemberDecision,
  setSuperAdmin,
  unbanMember,
} from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Medlem" };

export default async function MemberDetail({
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
    .from("profiles")
    .select(
      `id, full_name, username, bio, created_at, community_id, is_admin, is_super_admin,
       admin_banned, admin_banned_at, admin_confirmation_result, admin_confirmation_result_at,
       banned_by:admin_banned_by (full_name),
       decided_by:admin_confirmation_result_by (full_name),
       community:community_id (name)`,
    )
    .eq("id", id)
    .maybeSingle();

  if (error) console.error("[portal] could not read the member:", error);
  if (!data) notFound();

  const member = data as unknown as {
    id: string;
    full_name: string | null;
    username: string | null;
    bio: string | null;
    created_at: string | null;
    is_admin: boolean;
    is_super_admin: boolean;
    admin_banned: boolean | null;
    admin_banned_at: string | null;
    admin_confirmation_result: boolean | null;
    admin_confirmation_result_at: string | null;
    banned_by: { full_name: string | null } | null;
    decided_by: { full_name: string | null } | null;
    community: { name: string | null } | null;
  };

  // The email lives in profiles_contact, which a BRF admin of this member's förening may read
  // (profiles_contact_select). profiles_private — the hashed personnummer — is own-row-only and is
  // deliberately never queried here.
  const { data: contact } = await supabase
    .from("profiles_contact")
    .select("email")
    .eq("id", id)
    .maybeSingle();

  const isSelf = member.id === user.id;
  const scopeField =
    user.isSuperAdmin && scope.communityId ? (
      <input type="hidden" name="forening" value={scope.communityId} />
    ) : null;
  const idField = <input type="hidden" name="id" value={member.id} />;

  return (
    <>
      <Link className="back-link" href={withScope("/medlemmar", scope, user)}>
        ← Alla medlemmar
      </Link>

      <div className="page-head">
        <div>
          <h1>{member.full_name ?? member.username ?? "Namnlös"}</h1>
          <p className="lede">
            {member.community?.name ?? "Ingen förening"}
            {isSelf ? " · det här är du" : ""}
          </p>
        </div>
      </div>

      <Alert searchParams={query} />

      <div className="panel form-card">
        <dl className="facts">
          <dt>Roll</dt>
          <dd>
            {member.is_super_admin
              ? "Superadmin (Grannsams personal)"
              : member.is_admin
                ? "Föreningsadministratör"
                : "Medlem"}
          </dd>

          <dt>Status</dt>
          <dd>
            {member.admin_confirmation_result === null
              ? "Väntar på beslut"
              : member.admin_confirmation_result
                ? "Godkänd"
                : "Nekad"}
            {member.admin_confirmation_result_at
              ? ` · ${formatDateTime(member.admin_confirmation_result_at)}`
              : ""}
            {member.decided_by?.full_name ? ` av ${member.decided_by.full_name}` : ""}
          </dd>

          {member.admin_banned && (
            <>
              <dt>Avstängd</dt>
              <dd>
                {formatDateTime(member.admin_banned_at)}
                {member.banned_by?.full_name ? ` av ${member.banned_by.full_name}` : ""}
              </dd>
            </>
          )}

          <dt>E-post</dt>
          <dd>{contact?.email ?? "—"}</dd>

          <dt>Medlem sedan</dt>
          <dd>{formatDate(member.created_at)}</dd>

          {member.bio && (
            <>
              <dt>Presentation</dt>
              <dd className="prose">{member.bio}</dd>
            </>
          )}
        </dl>
      </div>

      {isSelf ? (
        <div className="notice">
          <strong>Din egen profil</strong>
          Behörighet och avstängning kan inte ändras på dig själv — varken här eller i appen. Det är
          databasen som vägrar, inte portalen, så en administratör kan aldrig låsa ut sig själv eller
          befordra sig själv. Be en kollega i styrelsen, eller Grannsams personal.
        </div>
      ) : (
        <>
          <div className="section">
            <h2>Medlemskap</h2>
            <p className="hint">
              Beslutet syns i appen och avgör om kontot räknas som en godkänd medlem i föreningen.
            </p>
            <div className="btn-row">
              {member.admin_confirmation_result !== true && (
                <form action={approveMember}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn">Godkänn</button>
                </form>
              )}
              {member.admin_confirmation_result !== false && (
                <form action={rejectMember}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn secondary">Neka</button>
                </form>
              )}
              {member.admin_confirmation_result !== null && (
                <form action={resetMemberDecision}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn secondary">Återställ beslut</button>
                </form>
              )}
            </div>
          </div>

          <div className="section">
            <h2>Administratör</h2>
            <p className="hint">
              En administratör kan skriva anslag, hantera ärenden och hantera medlemmar — i den här
              portalen och i appen.
            </p>
            <div className="btn-row">
              {member.is_admin ? (
                <form action={removeAdmin}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn secondary">Ta bort administratör</button>
                </form>
              ) : (
                <form action={makeAdmin}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn">Gör till administratör</button>
                </form>
              )}
            </div>
          </div>

          <div className="section">
            <h2>Avstängning</h2>
            <p className="hint">
              En avstängd medlem kan inte längre delta i föreningen i appen, och släpps inte in i den
              här portalen ens som administratör.
            </p>
            <div className="btn-row">
              {member.admin_banned ? (
                <form action={unbanMember}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn secondary">Ta bort avstängningen</button>
                </form>
              ) : (
                <form action={banMember}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn destructive">Stäng av medlemmen</button>
                </form>
              )}
            </div>
          </div>

          {user.isSuperAdmin && (
            <div className="section">
              <h2>Grannsams personal</h2>
              <p className="hint">
                Superadmin ser och ändrar alla föreningar. Ge det bara till Grannsams egen personal.
              </p>
              <div className="btn-row">
                <form action={setSuperAdmin}>
                  {idField}
                  {scopeField}
                  <input type="hidden" name="grant" value={member.is_super_admin ? "false" : "true"} />
                  <button
                    type="submit"
                    className={member.is_super_admin ? "btn destructive" : "btn secondary"}
                  >
                    {member.is_super_admin ? "Ta bort superadmin" : "Gör till superadmin"}
                  </button>
                </form>
              </div>
            </div>
          )}

          <div className="notice">
            <strong>Radera konto</strong>
            Konton raderas inte härifrån. Radering går genom <code>delete-account</code>, eftersom
            ett konto hänger ihop med grannarnas inlägg, aktiviteter och chattar — en radering i
            databasen tar med sig mer än medlemmen. Se <code>docs/security.md</code> i appens repo.
          </div>
        </>
      )}
    </>
  );
}
