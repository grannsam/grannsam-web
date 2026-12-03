/**
 * Supabase clients for the portal.
 *
 * The anon key is public by design — in this project RLS is the security boundary, not key secrecy
 * (see the app repo's CLAUDE.md → "Security posture"). What matters here is that the portal talks to
 * Postgres as the **signed-in user**, so the same policies that govern the mobile app govern the web
 * portal: `auth_user_is_admin() AND community_id = auth_user_community_id()` for a BRF admin,
 * `auth_user_is_super_admin()` for staff. The portal therefore adds no privilege of its own, and a
 * bug in its UI cannot grant one.
 *
 * There is deliberately NO service-role client in this repo. If a future feature seems to need one,
 * that is a sign the missing piece is a policy or an RPC, not a bypass.
 */
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";
import { supabaseConfig } from "./config";

/** For Server Components, pages and route handlers. */
export async function portalSupabase() {
  const { url, anonKey } = supabaseConfig();
  const store = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) store.set(name, value, options);
        } catch {
          // Server Components cannot set cookies. Refresh writes happen in route handlers and
          // middleware, which can; swallowing here is the documented @supabase/ssr pattern.
        }
      },
    },
  });
}

/**
 * For middleware, where cookies must be written onto a response that is about to be returned.
 * Returns the client and the response it mutates — return that same response, or a refreshed
 * session is computed and then thrown away.
 */
export function portalSupabaseForMiddleware(request: NextRequest, response: NextResponse) {
  const { url, anonKey } = supabaseConfig();

  const client = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });

  return { client, response };
}
