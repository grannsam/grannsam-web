/**
 * The authenticated shell. Every page under this layout has already passed the admin gate, because
 * `requirePortalUser()` runs here and redirects otherwise — a page cannot forget to check. Pages
 * call it again for the user object; that is a second validated read, not a second gate.
 *
 * The nav mirrors the app's admin burger menu (`src/navigation/config/routes.ts` in the app repo):
 * anslag, medlemmar, ärenden, chattar — plus Föreningar and CRM, which are staff-only and have no
 * equivalent in the app at all.
 *
 * The badges are counts of things waiting for someone, not totals: members awaiting a decision,
 * open ärenden nobody has taken, chats with an unread message. A total would be decoration; these
 * are the reason to click.
 */
import { requirePortalUser } from "@/lib/portal/session";
import { PORTAL_PATHS } from "@/lib/portal/config";
import { portalSupabase } from "@/lib/portal/supabase";
import { signStored } from "@/lib/portal/storage";
import { isUnread } from "./chattar/chat";
import { Avatar, BrandLeaf, Icon } from "./Icon";
import { PortalNav, type NavItem } from "./PortalNav";

async function pendingCounts(userId: string, communityId: string | null, isSuperAdmin: boolean) {
  const supabase = await portalSupabase();

  const [members, reports, chats, crm] = await Promise.all([
    communityId
      ? supabase
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("community_id", communityId)
          .is("deleted_at", null)
          .is("admin_confirmation_result", null)
      : Promise.resolve({ count: 0 }),
    communityId
      ? supabase
          .from("reports")
          .select("id", { count: "exact", head: true })
          .eq("community_id", communityId)
          .is("admin_id", null)
          .not("status", "in", "(resolved,put_down)")
      : Promise.resolve({ count: 0 }),
    supabase
      .from("chat_participants")
      .select("last_read_at, chats:chat_id (status, last_message_at, last_message_sender_id)")
      .eq("user_id", userId),
    // CRM accounts whose reply is waiting on a human. A count of the whole prospect list would be
    // decoration; these two statuses are the ones with someone on the other end of them. Not run
    // at all for a BRF admin, whose RLS would return 0 anyway — no reason to ask.
    isSuperAdmin
      ? supabase
          .from("crm_accounts")
          .select("id", { count: "exact", head: true })
          .in("status", ["replied", "interested"])
      : Promise.resolve({ count: 0 }),
  ]);

  const unread = ((chats as { data?: unknown }).data ?? []) as {
    last_read_at: string | null;
    chats: { status: string | null; last_message_at: string | null; last_message_sender_id: string | null } | null;
  }[];

  return {
    members: members.count ?? 0,
    reports: reports.count ?? 0,
    chats: unread.filter(
      (row) =>
        row.chats &&
        row.chats.status !== "resolved" &&
        isUnread(
          {
            last_message_at: row.chats.last_message_at,
            last_message_sender_id: row.chats.last_message_sender_id,
          },
          row.last_read_at,
          userId,
        ),
    ).length,
    crm: crm.count ?? 0,
  };
}

export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePortalUser();
  const counts = await pendingCounts(user.id, user.communityId, user.isSuperAdmin);

  const items: NavItem[] = [
    { href: "/", label: "Hem", icon: "home", ready: true },
    { href: "/anslag", label: "Anslag", icon: "megaphone", ready: true },
    { href: "/medlemmar", label: "Medlemmar", icon: "users", ready: true, count: counts.members },
    { href: "/arenden", label: "Ärenden", icon: "clipboard", ready: true, count: counts.reports },
    { href: "/chattar", label: "Chattar", icon: "chat", ready: true, count: counts.chats },
  ];
  if (user.isSuperAdmin) {
    items.push({ href: "/foreningar", label: "Föreningar", icon: "building", ready: true });
    items.push({ href: "/crm", label: "CRM", icon: "send", ready: true, count: counts.crm });
  }

  const avatars = await signStored("avatars", [user.avatarUrl]);

  // "https://abcdef.supabase.co" → "abcdef". Null rather than a guess if it is not that shape.
  const backend =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.match(/^https?:\/\/([a-z0-9-]+)\.supabase\./i)?.[1] ??
    null;

  return (
    <div className="portal-shell">
      <aside className="portal-sidebar">
        <div className="portal-brand">
          <BrandLeaf size={30} />
          <span className="words">
            <strong>Grannsam</strong>
            <span>Adminportal</span>
          </span>
        </div>

        <PortalNav items={items} />

        <div className="portal-who">
          <div className="me">
            <Avatar
              name={user.fullName}
              src={user.avatarUrl ? avatars.get(user.avatarUrl) : null}
              size={36}
              admin
            />
            <div>
              <div className="name">{user.fullName ?? user.email ?? "Inloggad"}</div>
              <div className="role">
                {user.isSuperAdmin ? "Superadmin" : (user.communityName ?? "Föreningsadmin")}
              </div>
              {/* Which database am I administering?
                *
                * Two environment variables are the ENTIRE difference between a dev portal and a
                * production one — same code, same Criipto application, same BankID. A production
                * deploy carrying dev's URL would sign staff in happily and show them the wrong
                * förening's members, with nothing on screen to say so. So the project ref is on
                * screen, for the people who know what it should say.
                *
                * Not hardcoded, and no verdict rendered: the ref is derived from the URL that is
                * actually in use, because this repo deliberately contains no project refs (see
                * docs/admin-portal.md). Superadmins only — a board member neither knows nor cares,
                * and it is already in the client bundle either way, being a NEXT_PUBLIC_ value. */}
              {user.isSuperAdmin && backend && <div className="backend">{backend}</div>}
            </div>
          </div>
          <form action={PORTAL_PATHS.signOut} method="post">
            <button type="submit" className="portal-signout">
              <Icon name="logout" size={16} />
              Logga ut
            </button>
          </form>
        </div>
      </aside>

      <main className="portal-main">{children}</main>
    </div>
  );
}
