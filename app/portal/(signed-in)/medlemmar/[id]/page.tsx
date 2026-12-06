import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, withScope } from "@/lib/portal/scope";
import { formatDate, formatDateTime } from "@/lib/portal/format";
import { signStored } from "@/lib/portal/storage";
import { Alert } from "../../Alert";
import { Avatar, Icon } from "../../Icon";
import { Section } from "../../Section";
import { MemberStateChips, RoleChip } from "../../Chips";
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
      `id, full_name, username, avatar_url, bio, created_at, community_id, is_admin, is_super_admin,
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
    avatar_url: string | null;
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

  const avatars = await signStored("avatars", [member.avatar_url]);
  const isSelf = member.id === user.id;
  const scopeField =
    user.isSuperAdmin && scope.communityId ? (
      <input type="hidden" name="forening" value={scope.communityId} />
    ) : null;
  const idField = <input type="hidden" name="id" value={member.id} />;

  return (
    <>
      <Link className="back-link" href={withScope("/medlemmar", scope, user)}>
        <Icon name="back" size={16} />
        Alla medlemmar
      </Link>

      <div className="page-head">
        <div style={{ display: "flex", gap: 16, alignItems: "center", minWidth: 0 }}>
          <Avatar
            name={member.full_name ?? member.username}
            src={member.avatar_url ? (avatars.get(member.avatar_url) ?? null) : null}
            size={62}
            admin={member.is_admin}
          />
          <div style={{ minWidth: 0 }}>
            <h1>{member.full_name ?? member.username ?? "Namnlös"}</h1>
            <p className="lede" style={{ margin: 0 }}>
              <RoleChip isSuperAdmin={member.is_super_admin} isAdmin={member.is_admin} />
              <MemberStateChips
                banned={member.admin_banned}
                decision={member.admin_confirmation_result}
              />
              <span>
                {member.community?.name ?? "Ingen förening"}
                {isSelf ? " · det här är du" : ""}
              </span>
            </p>
          </div>
        </div>
      </div>

      <Alert searchParams={query} />

      <div className="panel pad">
        <dl className="facts">
          <div>
            <dt>
              <Icon name="shield" size={14} />
              Behörighet
            </dt>
            <dd>
              {member.is_super_admin
                ? "Grannsams personal — ser och ändrar alla föreningar"
                : member.is_admin
                  ? "Styrelsen — anslag, ärenden och medlemmar i den här föreningen"
                  : "Vanlig medlem — ingen åtkomst till portalen"}
            </dd>
          </div>

          <div>
            <dt>
              <Icon name="check" size={14} />
              Status
            </dt>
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
          </div>

          {member.admin_banned && (
            <div>
              <dt>
                <Icon name="ban" size={14} />
                Avstängd
              </dt>
              <dd>
                {formatDateTime(member.admin_banned_at)}
                {member.banned_by?.full_name ? ` av ${member.banned_by.full_name}` : ""}
              </dd>
            </div>
          )}

          <div>
            <dt>
              <Icon name="mail" size={14} />
              E-post
            </dt>
            <dd>{contact?.email ?? "—"}</dd>
          </div>

          <div>
            <dt>
              <Icon name="clock" size={14} />
              Medlem sedan
            </dt>
            <dd>{formatDate(member.created_at)}</dd>
          </div>

          {member.bio && (
            <div className="wide">
              <dt>Presentation</dt>
              <dd className="prose">{member.bio}</dd>
            </div>
          )}
        </dl>
      </div>

      {isSelf ? (
        <div className="notice">
          <Icon name="shield" size={18} />
          <div>
            <strong>Din egen profil</strong>
            Behörighet och avstängning kan inte ändras på dig själv — varken här eller i appen. Det
            är databasen som vägrar, inte portalen, så en administratör kan aldrig låsa ut sig själv
            eller befordra sig själv. Be en kollega i styrelsen, eller Grannsams personal.
          </div>
        </div>
      ) : (
        <>
          <Section
            icon="check"
            title="Medlemskap"
            hint="Beslutet syns i appen och avgör om kontot räknas som en godkänd medlem."
          >
            <div className="btn-row">
              {member.admin_confirmation_result !== true && (
                <form action={approveMember}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn">
                    <Icon name="check" size={17} />
                    Godkänn
                  </button>
                </form>
              )}
              {member.admin_confirmation_result !== false && (
                <form action={rejectMember}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn secondary">
                    <Icon name="cross" size={17} />
                    Neka
                  </button>
                </form>
              )}
              {member.admin_confirmation_result !== null && (
                <form action={resetMemberDecision}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn secondary">
                    <Icon name="refresh" size={17} />
                    Återställ beslut
                  </button>
                </form>
              )}
            </div>
          </Section>

          <Section
            icon="shield"
            title="Administratör"
            hint="En administratör kan skriva anslag och hantera ärenden och medlemmar — här och i appen."
          >
            <div className="btn-row">
              {member.is_admin ? (
                <form action={removeAdmin}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn secondary">
                    <Icon name="cross" size={17} />
                    Ta bort administratör
                  </button>
                </form>
              ) : (
                <form action={makeAdmin}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn">
                    <Icon name="shield" size={17} />
                    Gör till administratör
                  </button>
                </form>
              )}
            </div>
          </Section>

          <Section
            icon="ban"
            title="Avstängning"
            hint="En avstängd medlem kan inte delta i föreningen i appen, och släpps inte in här ens som administratör."
          >
            <div className="btn-row">
              {member.admin_banned ? (
                <form action={unbanMember}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn secondary">
                    <Icon name="refresh" size={17} />
                    Ta bort avstängningen
                  </button>
                </form>
              ) : (
                <form action={banMember}>
                  {idField}
                  {scopeField}
                  <button type="submit" className="btn destructive">
                    <Icon name="ban" size={17} />
                    Stäng av medlemmen
                  </button>
                </form>
              )}
            </div>
          </Section>

          {user.isSuperAdmin && (
            <Section
              icon="shield"
              title="Grannsams personal"
              hint="Superadmin ser och ändrar alla föreningar. Ge det bara till Grannsams egen personal."
            >
              <div className="btn-row">
                <form action={setSuperAdmin}>
                  {idField}
                  {scopeField}
                  <input
                    type="hidden"
                    name="grant"
                    value={member.is_super_admin ? "false" : "true"}
                  />
                  <button
                    type="submit"
                    className={member.is_super_admin ? "btn destructive" : "btn secondary"}
                  >
                    <Icon name="shield" size={17} />
                    {member.is_super_admin ? "Ta bort superadmin" : "Gör till superadmin"}
                  </button>
                </form>
              </div>
            </Section>
          )}

          <div className="notice">
            <Icon name="trash" size={18} />
            <div>
              <strong>Radera konto</strong>
              Konton raderas inte härifrån. Radering går genom <code>delete-account</code>, eftersom
              ett konto hänger ihop med grannarnas inlägg, aktiviteter och chattar — en radering i
              databasen tar med sig mer än medlemmen. Se <code>docs/security.md</code> i appens repo.
            </div>
          </div>
        </>
      )}
    </>
  );
}
