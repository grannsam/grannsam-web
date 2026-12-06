import { NextResponse } from "next/server";
import { PORTAL_PATHS, portalUrl } from "@/lib/portal/config";
import { portalSupabase } from "@/lib/portal/supabase";

/** POST only: a GET sign-out can be triggered by any image tag or link prefetch. */
export async function POST() {
  const supabase = await portalSupabase();
  const { error } = await supabase.auth.signOut();
  if (error) console.error("[portal] sign-out failed:", error);
  return NextResponse.redirect(portalUrl(PORTAL_PATHS.login), { status: 303 });
}
