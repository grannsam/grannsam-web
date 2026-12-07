/**
 * Portal home.
 *
 * Read-only, as asked — nothing here changes anything. But not inert, and not a wall of counters:
 * the page opens with whatever is actually waiting for a human, **with the faces of the people it
 * is waiting on**, because an admin recognises three neighbours faster than they read the number 3.
 * Under that sit the counts, and under those the newest unresolved ärenden with the reporter's own
 * avatar on each row — the shape the app's feed and inbox use.
 *
 * The numbers come from the same RLS-governed tables the app reads, through the signed-in user's
 * session, so a BRF admin sees their own förening and a super admin sees the one they picked.
 * Nothing is cached: an admin acting on a stale count is worse than one waiting 200 ms.
 */
import Link from "next/link";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { resolveScope, withScope } from "@/lib/portal/scope";
import { formatWhen, preview } from "@/lib/portal/format";
import { signStored } from "@/lib/portal/storage";
import { Alert } from "./Alert";
import { CommunityPicker } from "./CommunityPicker";
import { Avatar, AvatarStack, Icon } from "./Icon";
import { Empty, Section } from "./Section";
import { statusOf } from "./arenden/status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hem" };

interface RecentReport {
  id: string;
  title: string;
  status: string | null;
  created_at: string | null;
  admin_id: string | null;
  reporter: { full_name: string | null; avatar_url: string | null; is_admin: boolean | null } | null;
}

interface WaitingMember {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

export default async function PortalHome({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requirePortalUser();
  const scope = await resolveScope(user, params);
  const supabase = await portalSupabase();
  const communityId = scope.communityId;

  const [members, waiting, announcements, openReports, communities, crmWaiting, latestReports] =
    await Promise.all([
      communityId
        ? supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .eq("community_id", communityId)
            .is("deleted_at", null)
        : Promise.resolve({ count: null }),
      // The people, not just how many: eight is more than fits on the band and nobody needs a
      // ninth face to decide to click.
      communityId
        ? supabase
            .from("profiles")
            .select("id, full_name, username, avatar_url")
            .eq("community_id", communityId)
            .is("deleted_at", null)
            .is("admin_confirmation_result", null)
            .order("created_at", { ascending: true })
            .limit(8)
        : Promise.resolve({ data: [] }),
      communityId
        ? supabase
            .from("announcements")
            .select("id", { count: "exact", head: true })
            .eq("community_id", communityId)
        : Promise.resolve({ count: null }),
      communityId
        ? supabase
            .from("reports")
            .select("id", { count: "exact", head: true })
            .eq("community_id", communityId)
            .is("resolved_at", null)
        : Promise.resolve({ count: null }),
      user.isSuperAdmin
        ? supabase.from("communities").select("id", { count: "exact", head: true })
        : Promise.resolve({ count: null }),
      // Staff only, and not scoped to a förening: a CRM reply is waiting on Grannsam, not on a
      // board. It joins the band rather than the stat cards because it is a thing to do today.
      user.isSuperAdmin
        ? supabase
            .from("crm_accounts")
            .select("id", { count: "exact", head: true })
            .in("status", ["replied", "interested"])
        : Promise.resolve({ count: null }),
      communityId
        ? supabase
            .from("reports")
            .select(
              "id, title, status, created_at, admin_id, reporter:user_id (full_name, avatar_url, is_admin)",
            )
            .eq("community_id", communityId)
            .is("resolved_at", null)
            .order("created_at", { ascending: false })
            .limit(5)
        : Promise.resolve({ data: [] }),
    ]);

  const recent = ((latestReports as { data?: unknown }).data ?? []) as unknown as RecentReport[];
  const pending = ((waiting as { data?: unknown }).data ?? []) as WaitingMember[];
  const unclaimed = recent.filter((report) => !report.admin_id).length;
  const crm = crmWaiting.count ?? 0;

  // One signing request covers every face on the page.
  const avatars = await signStored("avatars", [
    ...pending.map((member) => member.avatar_url),
    ...recent.map((report) => report.reporter?.avatar_url),
  ]);
  const signed = (value: string | null | undefined) => (value ? (avatars.get(value) ?? null) : null);

  const greetingName = user.fullName?.split(" ")[0] ?? null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{greetingName ? `Hej ${greetingName}` : "Hej"}</h1>
          <p className="lede">
            {user.isSuperAdmin
              ? `Superadmin · visar ${scope.communityName ?? "ingen förening"}`
              : (scope.communityName ?? "Din förening")}
          </p>
        </div>
        <CommunityPicker scope={scope} action="/" />
      </div>

      <Alert searchParams={params} />

      {/* The band only exists when something is actually waiting. A permanent "allt är klart"
          banner is furniture; an admin learns to stop seeing it, and then stops seeing it on the
          day it says something else. */}
      {(pending.length > 0 || unclaimed > 0 || crm > 0) && (
        <div className="band">
          <div className="grow">
            <h2>Väntar på dig</h2>
            <p>
              {[
                pending.length > 0
                  ? `${pending.length} ${pending.length === 1 ? "nytt konto" : "nya konton"} att godkänna`
                  : null,
                unclaimed > 0
                  ? `${unclaimed} ${unclaimed === 1 ? "ärende" : "ärenden"} som ingen har tagit`
                  : null,
                crm > 0 ? `${crm} i CRM som har svarat` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          {pending.length > 0 && (
            <div className="faces">
              <AvatarStack
                faces={pending.map((member) => ({
                  name: member.full_name ?? member.username,
                  src: signed(member.avatar_url),
                }))}
              />
              <Link className="btn" href={withScope("/medlemmar", scope, user)}>
                Granska
                <Icon name="arrow-right" size={16} />
              </Link>
            </div>
          )}
          {pending.length === 0 && unclaimed > 0 && (
            <Link className="btn" href={withScope("/arenden", scope, user)}>
              Till ärendena
              <Icon name="arrow-right" size={16} />
            </Link>
          )}
          {pending.length === 0 && unclaimed === 0 && crm > 0 && (
            <Link className="btn" href="/crm?vy=svar">
              Till CRM
              <Icon name="arrow-right" size={16} />
            </Link>
          )}
        </div>
      )}

      <div className="cards">
        <Stat
          href={withScope("/medlemmar", scope, user)}
          icon="users"
          title="Medlemmar"
          value={members.count}
          note={pending.length > 0 ? `${pending.length} väntar på beslut` : "Alla är besvarade"}
          live={pending.length > 0}
        />
        <Stat
          href={withScope("/anslag", scope, user)}
          icon="megaphone"
          title="Anslag"
          value={announcements.count}
          note="På anslagstavlan"
        />
        <Stat
          href={withScope("/arenden", scope, user)}
          icon="clipboard"
          title="Olösta ärenden"
          value={openReports.count}
          note="Utan lösningsdatum"
        />
        {user.isSuperAdmin && (
          <Stat
            href="/foreningar"
            icon="building"
            title="Föreningar"
            value={communities.count}
            note="Totalt på plattformen"
          />
        )}
      </div>

      <Section icon="clipboard" title="Senaste olösta ärenden">
        {recent.length === 0 ? (
          <Empty icon="check">Inga olösta ärenden just nu.</Empty>
        ) : (
          <ul className="stack">
            {recent.map((report) => {
              const status = statusOf(report.status);
              return (
                <li key={report.id}>
                  <Link
                    className={`tile${report.admin_id ? "" : " accent-amber"}`}
                    href={withScope(`/arenden/${report.id}`, scope, user)}
                  >
                    <Avatar
                      name={report.reporter?.full_name ?? null}
                      src={signed(report.reporter?.avatar_url)}
                      admin={Boolean(report.reporter?.is_admin)}
                    />
                    <div className="grow">
                      <div className="title">
                        {preview(report.title, 70)}
                        {!report.admin_id && <span className="badge amber">Ingen har tagit den</span>}
                      </div>
                      <div className="meta">
                        {report.reporter?.full_name ?? "Okänd"}
                        <span className="dot" aria-hidden="true">
                          ·
                        </span>
                        {status.label}
                      </div>
                    </div>
                    <div className="rail">
                      <span className="when">{formatWhen(report.created_at)}</span>
                    </div>
                    <span className="chev">
                      <Icon name="chevron" size={20} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}

function Stat({
  href,
  icon,
  title,
  value,
  note,
  live = false,
}: {
  href: string;
  icon: string;
  title: string;
  value: number | null | undefined;
  note: string;
  /** Something in here needs a person — the tile carries the amber treatment rather than green. */
  live?: boolean;
}) {
  return (
    <Link className={`card${live ? " live" : ""}`} href={href}>
      <span className="mark" aria-hidden="true">
        <Icon name={icon} size={17} />
      </span>
      <span className="go" aria-hidden="true">
        <Icon name="arrow-right" size={17} />
      </span>
      <div className="value">{value ?? "—"}</div>
      <h2>{title}</h2>
      <p>{note}</p>
    </Link>
  );
}
