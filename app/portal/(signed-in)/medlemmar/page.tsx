import Link from "next/link";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, type Scope } from "@/lib/portal/scope";
import { formatDate } from "@/lib/portal/format";
import { signStored } from "@/lib/portal/storage";
import { Alert } from "../Alert";
import { CommunityPicker } from "../CommunityPicker";
import { Avatar, Icon } from "../Icon";
import { Empty, Section } from "../Section";
import { MemberStateChips, RoleChip, memberAccent } from "../Chips";
import { approveMember, rejectMember } from "./actions";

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
  const board = approved.filter((m) => m.is_admin).length;

  // One signing request for the whole page. avatar_url holds public URLs for a private bucket, so
  // it has to be signed to render at all — see lib/portal/storage.ts.
  const avatars = await signStored("avatars", members.map((m) => m.avatar_url));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Medlemmar</h1>
          <p className="lede">
            {scope.communityName ?? "Föreningen"} · {members.length} konton, varav {board} i styrelsen
          </p>
        </div>
        <CommunityPicker scope={scope} action="/medlemmar" />
      </div>

      <Alert searchParams={params} />

      {/* Decided here, not on a detail page. The decision needs a name and a face, both of which
          are already on the row, and an admin with eleven new neighbours should not have to open
          and come back eleven times. */}
      <Section
        icon="clock"
        title="Väntar på beslut"
        count={pending.length}
        hint={pending.length > 0 ? "Godkänn eller neka direkt härifrån." : undefined}
      >
        {pending.length === 0 ? (
          <Empty icon="check">Inga konton väntar på beslut.</Empty>
        ) : (
          <ul className="stack">
            {pending.map((member) => (
              <li key={member.id} className="tile accent-amber">
                <Avatar
                  name={member.full_name ?? member.username}
                  src={member.avatar_url ? (avatars.get(member.avatar_url) ?? null) : null}
                  admin={member.is_admin}
                />
                <div className="grow">
                  <div className="title">
                    <Link href={detailHref(member.id, scope, user.isSuperAdmin)}>
                      {member.full_name ?? member.username ?? "Namnlös"}
                    </Link>
                  </div>
                  <div className="meta">Ansökte {formatDate(member.created_at)}</div>
                </div>
                <div className="actions">
                  <form action={approveMember}>
                    <input type="hidden" name="id" value={member.id} />
                    <input type="hidden" name="retur" value="lista" />
                    {user.isSuperAdmin && scope.communityId && (
                      <input type="hidden" name="forening" value={scope.communityId} />
                    )}
                    <button type="submit" className="btn small">
                      <Icon name="check" />
                      Godkänn
                    </button>
                  </form>
                  <form action={rejectMember}>
                    <input type="hidden" name="id" value={member.id} />
                    <input type="hidden" name="retur" value="lista" />
                    {user.isSuperAdmin && scope.communityId && (
                      <input type="hidden" name="forening" value={scope.communityId} />
                    )}
                    <button type="submit" className="btn secondary small icon" title="Neka ansökan" aria-label="Neka ansökan">
                      <Icon name="cross" />
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Group
        title="Medlemmar"
        icon="users"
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
          hint="Beslutet kan återställas inifrån medlemmen."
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

function detailHref(id: string, scope: Scope, isSuper: boolean): string {
  return isSuper && scope.communityId
    ? `/medlemmar/${id}?forening=${scope.communityId}`
    : `/medlemmar/${id}`;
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
  hint?: string;
  members: Member[];
  avatars: Map<string, string>;
  scope: Scope;
  isSuper: boolean;
  emptyText: string;
}) {
  return (
    <Section icon={icon} title={title} count={members.length} hint={hint}>
      {members.length === 0 ? (
        <Empty icon={icon}>{emptyText}</Empty>
      ) : (
        <ul className="stack">
          {members.map((member) => (
            <li key={member.id}>
              <Link
                className={`tile${memberAccent(member)}`}
                href={detailHref(member.id, scope, isSuper)}
              >
                <Avatar
                  name={member.full_name ?? member.username}
                  src={member.avatar_url ? (avatars.get(member.avatar_url) ?? null) : null}
                  admin={member.is_admin}
                />
                <div className="grow">
                  <div className="title">
                    {member.full_name ?? member.username ?? "Namnlös"}
                    <RoleChip isSuperAdmin={member.is_super_admin} isAdmin={member.is_admin} />
                    <MemberStateChips
                      banned={member.admin_banned}
                      decision={member.admin_confirmation_result}
                    />
                  </div>
                  <div className="meta">Medlem sedan {formatDate(member.created_at)}</div>
                </div>
                <span className="chev">
                  <Icon name="chevron" size={20} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
