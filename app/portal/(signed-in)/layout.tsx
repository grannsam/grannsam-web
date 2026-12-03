/**
 * The authenticated shell. Every page under this layout has already passed the admin gate, because
 * `requirePortalUser()` runs here and redirects otherwise — a page cannot forget to check.
 *
 * The nav mirrors the app's admin burger menu (src/navigation/config/routes.ts in the app repo):
 * reports, member management, announcements, chats. Only Hem is built in this slice; the rest are
 * listed so the shape of the finished portal is visible, and marked "Snart" rather than linked.
 */
import { requirePortalUser } from "@/lib/portal/session";
import { PORTAL_PATHS } from "@/lib/portal/config";
import { PortalNav, type NavItem } from "./PortalNav";

export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePortalUser();

  const items: NavItem[] = [
    { href: "/", label: "Hem", ready: true },
    { href: "/anslag", label: "Anslag", ready: false },
    { href: "/medlemmar", label: "Medlemmar", ready: false },
    { href: "/arenden", label: "Ärenden", ready: false },
    { href: "/chattar", label: "Chattar", ready: false },
  ];
  if (user.isSuperAdmin) {
    items.push({ href: "/foreningar", label: "Föreningar", ready: false });
  }

  return (
    <div className="portal-shell">
      <aside className="portal-sidebar">
        <div className="portal-brand">
          <strong>Grannsam</strong>
          <span>Admin</span>
        </div>

        <PortalNav items={items} />

        <div className="portal-who">
          <div className="name">{user.fullName ?? user.email ?? "Inloggad"}</div>
          <div className="role">
            {user.isSuperAdmin
              ? "Superadmin"
              : (user.communityName ?? "Föreningsadmin")}
          </div>
          <form action={PORTAL_PATHS.signOut} method="post">
            <button type="submit" className="portal-signout">
              Logga ut
            </button>
          </form>
        </div>
      </aside>

      <main className="portal-main">{children}</main>
    </div>
  );
}
