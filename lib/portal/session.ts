/**
 * Who is signed in, and may they use the portal at all.
 *
 * V1 IS ADMINS ONLY. A regular member of any förening can hold a perfectly valid Grannsam account
 * and complete BankID here, and must still be refused — the portal is not rolled out to members
 * yet. So "signed in" and "allowed in" are two different states, and this module returns them as
 * two different things rather than one boolean.
 *
 * This gate is a courtesy, not the security boundary. Even if it were removed entirely, RLS would
 * still refuse a member every write the portal offers; what the gate buys is an honest screen
 * instead of a wall of failed requests.
 */
import { redirect } from "next/navigation";
import { PORTAL_PATHS } from "./config";
import { portalSupabase } from "./supabase";

export type PortalRole = "brf_admin" | "super_admin";

export interface PortalUser {
  id: string;
  email: string | null;
  fullName: string | null;
  /** As stored: often a full public-object URL for a private bucket. Sign it with `signStored`. */
  avatarUrl: string | null;
  communityId: string | null;
  communityName: string | null;
  role: PortalRole;
  /** Convenience for the many places that branch on staff vs förening admin. */
  isSuperAdmin: boolean;
}

export type PortalAccess =
  | { status: "signed_out" }
  /** A real, authenticated Grannsam account that is not an admin — or is banned/deleted. */
  | { status: "no_access"; fullName: string | null }
  | { status: "ok"; user: PortalUser };

export async function readPortalAccess(): Promise<PortalAccess> {
  const supabase = await portalSupabase();

  // getUser(), not getSession(): getSession trusts the cookie as it stands, getUser validates it
  // against the auth server. For an authorization decision, only the validated one will do.
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return { status: "signed_out" };

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name, avatar_url, community_id, is_admin, is_super_admin, admin_banned, deleted_at")
    .eq("id", user.id)
    .single();

  if (profileError || !profile) {
    // An auth user with no readable profile is not something to guess about.
    console.error("[portal] could not read the profile for the signed-in user:", profileError);
    return { status: "no_access", fullName: null };
  }

  const fullName = (profile.full_name as string | null) ?? null;

  if (profile.deleted_at || profile.admin_banned) {
    return { status: "no_access", fullName };
  }

  const isSuperAdmin = profile.is_super_admin === true;
  const isAdmin = profile.is_admin === true;
  if (!isSuperAdmin && !isAdmin) {
    return { status: "no_access", fullName };
  }

  const communityId = (profile.community_id as string | null) ?? null;
  let communityName: string | null = null;
  if (communityId) {
    const { data: community } = await supabase
      .from("communities")
      .select("name")
      .eq("id", communityId)
      .single();
    communityName = (community?.name as string | null) ?? null;
  }

  return {
    status: "ok",
    user: {
      id: user.id,
      email: user.email ?? null,
      fullName,
      avatarUrl: (profile.avatar_url as string | null) ?? null,
      communityId,
      communityName,
      role: isSuperAdmin ? "super_admin" : "brf_admin",
      isSuperAdmin,
    },
  };
}

/** For pages: returns the user, or leaves via redirect. Never returns null. */
export async function requirePortalUser(): Promise<PortalUser> {
  const access = await readPortalAccess();
  if (access.status === "ok") return access.user;
  redirect(access.status === "signed_out" ? PORTAL_PATHS.login : PORTAL_PATHS.noAccess);
}
