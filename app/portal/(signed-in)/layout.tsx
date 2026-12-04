/**
 * The authenticated shell. Every page under this layout has already passed the admin gate, because
 * `requirePortalUser()` runs here and redirects otherwise — a page cannot forget to check. Pages
 * call it again for the user object; that is a second validated read, not a second gate.
 *
 * The nav mirrors the app's admin burger menu (`src/navigation/config/routes.ts` in the app repo):
 * anslag, medlemmar, ärenden, chattar — plus Föreningar, which is staff-only and has no equivalent
 * in the app at all.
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
import { Avatar, Icon } from "./Icon";
import { PortalNav, type NavItem } from "./PortalNav";

async function pendingCounts(userId: string, communityId: string | null) {
  const supabase = await portalSupabase();

  const [members, reports, chats] = await Promise.all([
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
  };
}

export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePortalUser();
  const counts = await pendingCounts(user.id, user.communityId);

  const items: NavItem[] = [
    { href: "/", label: "Hem", icon: "home", ready: true },
    { href: "/anslag", label: "Anslag", icon: "megaphone", ready: true },
    { href: "/medlemmar", label: "Medlemmar", icon: "users", ready: true, count: counts.members },
    { href: "/arenden", label: "Ärenden", icon: "clipboard", ready: true, count: counts.reports },
    { href: "/chattar", label: "Chattar", icon: "chat", ready: true, count: counts.chats },
  ];
  if (user.isSuperAdmin) {
    items.push({ href: "/foreningar", label: "Föreningar", icon: "building", ready: true });
    items.push({ href: "/crm", label: "CRM", icon: "mail", ready: true });
  }

  const avatars = await signStored("avatars", [user.avatarUrl]);

  return (
    <div className="portal-shell">
      <aside className="portal-sidebar">
        <div className="portal-brand">
          <span className="dot" aria-hidden="true">
            G
          </span>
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
