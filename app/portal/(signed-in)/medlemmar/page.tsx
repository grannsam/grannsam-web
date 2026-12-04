import Link from "next/link";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, type Scope } from "@/lib/portal/scope";
import { formatDate } from "@/lib/portal/format";
import { signStored } from "@/lib/portal/storage";
import { Alert } from "../Alert";
import { CommunityPicker } from "../CommunityPicker";
import { Avatar, Icon } from "../Icon";

export const dynamic = "force-dynamic";
export const metadata = { title: "Medlemmar" };

interface Member {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  created_at: string | null;
  is_admin: boolean;
  is_super_admin: boolean;
  admin_banned: boolean | null;
  admin_confirmation_result: boolean | null;
}

/**
 * Grouped exactly as the app's MemberManagement screen groups them: awaiting a decision first,
 * because that is the only group with work in it; then members, admins first; then rejected.
 */
export default async function MedlemmarPage({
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
        .from("profiles")
        .select(
          "id, full_name, username, avatar_url, created_at, is_admin, is_super_admin, admin_banned, admin_confirmation_result",
        )
        .eq("community_id", scope.communityId)
        .is("deleted_at", null)
        .order("full_name")
    : { data: [], error: null };

  if (error) console.error("[portal] could not read members:", error);
  const members = (data ?? []) as Member[];

  const pending = members.filter((m) => m.admin_confirmation_result === null);
  const approved = members
    .filter((m) => m.admin_confirmation_result === true)
    .sort((a, b) => Number(b.is_admin) - Number(a.is_admin));
  const rejected = members.filter((m) => m.admin_confirmation_result === false);

  // One signing request for the whole page. avatar_url holds public URLs for a private bucket, so
  // it has to be signed to render at all — see lib/portal/storage.ts.
  const avatars = await signStored("avatars", members.map((m) => m.avatar_url));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Medlemmar</h1>
          <p className="lede">
            {scope.communityName ?? "Föreningen"} · {members.length} konton
          </p>
        </div>
        <CommunityPicker scope={scope} action="/medlemmar" />
      </div>

      <Alert searchParams={params} />

      <Group
        title="Väntar på beslut"
        icon="clock"
        hint="Nya konton som ingen i styrelsen har godkänt eller nekat än."
        members={pending}
        avatars={avatars}
        scope={scope}
        isSuper={user.isSuperAdmin}
        emptyText="Inga konton väntar på beslut."
      />

      <Group
        title="Medlemmar"
        icon="users"
        hint="Godkända konton. Administratörer först."
        members={approved}
        avatars={avatars}
        scope={scope}
        isSuper={user.isSuperAdmin}
        emptyText="Inga godkända medlemmar än."
      />

      {rejected.length > 0 && (
        <Group
          title="Nekade"
          icon="cross"
          hint="Konton som nekats. Beslutet kan återställas."
          members={rejected}
          avatars={avatars}
          scope={scope}
          isSuper={user.isSuperAdmin}
          emptyText=""
        />
      )}
    </>
  );
}

function Group({
  title,
  icon,
  hint,
  members,
  avatars,
  scope,
  isSuper,
  emptyText,
}: {
  title: string;
  icon: string;
  hint: string;
  members: Member[];
  avatars: Map<string, string>;
  scope: Scope;
  isSuper: boolean;
  emptyText: string;
}) {
  return (
    <div className="section">
      <h2>
        <Icon name={icon} size={19} />
        {title}
        {members.length > 0 && <span className="badge grey">{members.length}</span>}
      </h2>
      <p className="hint">{hint}</p>
      {members.length === 0 ? (
        <div className="empty">{emptyText}</div>
      ) : (
        <ul className="stack">
          {members.map((member) => (
            <li key={member.id}>
              <Link
                className="tile"
                href={
                  isSuper && scope.communityId
                    ? `/medlemmar/${member.id}?forening=${scope.communityId}`
                    : `/medlemmar/${member.id}`
                }
              >
                <Avatar
                  name={member.full_name ?? member.username}
                  src={member.avatar_url ? avatars.get(member.avatar_url) : null}
                />
                <div className="grow">
                  <div className="title">
                    {member.full_name ?? member.username ?? "Namnlös"}
                    {member.is_super_admin && (
                      <span className="badge green">
                        <Icon name="shield" />
                        Superadmin
                      </span>
                    )}
                    {member.is_admin && !member.is_super_admin && (
                      <span className="badge green">
                        <Icon name="shield" />
                        Admin
                      </span>
                    )}
                    {member.admin_banned && (
                      <span className="badge red">
                        <Icon name="ban" />
                        Avstängd
                      </span>
                    )}
                    {member.admin_confirmation_result === null && (
                      <span className="badge amber">
                        <Icon name="clock" />
                        Väntar
                      </span>
                    )}
                    {member.admin_confirmation_result === false && (
                      <span className="badge grey">Nekad</span>
                    )}
                  </div>
                  <div className="sub">Medlem sedan {formatDate(member.created_at)}</div>
                </div>
                <span className="chev">
                  <Icon name="chevron" size={20} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
