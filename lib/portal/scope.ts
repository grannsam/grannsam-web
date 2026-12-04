/**
 * Which förening a page is about.
 *
 * A BRF admin has exactly one, and `?forening=` is ignored for them — not merely unused, ignored:
 * if it were honoured, the URL would become an access-control surface, and the only thing stopping
 * a hand-edited id would be RLS. RLS *would* stop it, but a page that renders "Brf Annan" with
 * zero rows in it is a worse answer than one that never left your own förening.
 *
 * A super admin has none of their own in the useful sense — staff administer everyone — so they get
 * a picker, and `?forening=` is how it persists across a navigation.
 */
import { portalSupabase } from "./supabase";
import type { PortalUser } from "./session";

export interface Community {
  id: string;
  name: string;
  postcode: string | null;
}

export interface Scope {
  /** The förening this page is about. Null only for a super admin with no communities at all. */
  communityId: string | null;
  communityName: string | null;
  /** Populated for a super admin, so the picker can be rendered. Empty for a BRF admin. */
  choices: Community[];
}

export async function resolveScope(
  user: PortalUser,
  searchParams: Record<string, string | string[] | undefined> = {},
): Promise<Scope> {
  if (!user.isSuperAdmin) {
    return { communityId: user.communityId, communityName: user.communityName, choices: [] };
  }

  const supabase = await portalSupabase();
  const { data, error } = await supabase
    .from("communities")
    .select("id, name, postcode")
    .order("name");

  if (error) console.error("[portal] could not list communities for the scope picker:", error);
  const choices = (data ?? []) as Community[];

  const asked = typeof searchParams.forening === "string" ? searchParams.forening : null;
  const chosen =
    choices.find((c) => c.id === asked) ??
    choices.find((c) => c.id === user.communityId) ??
    choices[0] ??
    null;

  return {
    communityId: chosen?.id ?? null,
    communityName: chosen?.name ?? null,
    choices,
  };
}

/** Appends the scope to a path, so links inside a super admin's session stay in the same förening. */
export function withScope(path: string, scope: Scope, user: PortalUser): string {
  if (!user.isSuperAdmin || !scope.communityId) return path;
  const join = path.includes("?") ? "&" : "?";
  return `${path}${join}forening=${encodeURIComponent(scope.communityId)}`;
}
