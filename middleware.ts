import { NextResponse, type NextRequest } from "next/server";
import { CANONICAL_HOST } from "@/lib/site";
import { PORTAL_BASE, PORTAL_HOST } from "@/lib/portal/config";
import { portalSupabaseForMiddleware } from "@/lib/portal/supabase";

const ALIAS_HOSTS = new Set(["grannsam.vercel.app"]);

/**
 * The admin portal is served from its own host out of this same deployment: requests to
 * PORTAL_HOST are rewritten from `/x` to `/portal/x`, so `app/portal/**` answers at the subdomain
 * root. Deploying it needs a DNS record and the domain added to this Vercel project — no second
 * project, no second repo.
 */
const [PORTAL_HOSTNAME, PORTAL_PORT = ""] = PORTAL_HOST.toLowerCase().split(":");

// `Host` carries a port in local development (`localhost:3000`) and the comparison below strips
// it, so PORTAL_HOST must be reduced to the same shape or local dev can never match the portal.
// The port is kept separately because `portalUrl()` needs it in the absolute `redirect_uri`.
function isPortalHost(host: string): boolean {
  return host === PORTAL_HOSTNAME;
}

/** Preview deployments have no portal subdomain, so the raw `/portal` path is left reachable there. */
function isPreviewHost(host: string): boolean {
  return host.endsWith(".vercel.app");
}

async function handlePortal(request: NextRequest): Promise<NextResponse> {
  const url = request.nextUrl.clone();
  url.pathname = url.pathname === "/" ? PORTAL_BASE : `${PORTAL_BASE}${url.pathname}`;

  const response = NextResponse.rewrite(url);
  response.headers.set("X-Robots-Tag", "noindex, nofollow");

  // Refresh the Supabase session here, where cookies can still be written onto the response.
  // Server Components cannot write cookies, so without this an expired access token would leave
  // the user looking signed out until they reloaded twice.
  try {
    const { client } = portalSupabaseForMiddleware(request, response);
    await client.auth.getUser();
  } catch (error) {
    // Missing Supabase config, or the auth server being unreachable, must not take the portal's
    // own error pages down with it. The page-level gate will redirect to login.
    console.error("[portal] session refresh in middleware failed:", error);
  }

  return response;
}

export async function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0]?.toLowerCase() ?? "";

  if (isPortalHost(host)) {
    return handlePortal(request);
  }

  // The portal must not also answer on the marketing host: one surface, one origin, one cookie jar.
  if (request.nextUrl.pathname.startsWith(PORTAL_BASE) && !isPreviewHost(host)) {
    const url = request.nextUrl.clone();
    url.hostname = PORTAL_HOSTNAME;
    url.port = PORTAL_PORT;
    url.pathname = request.nextUrl.pathname.slice(PORTAL_BASE.length) || "/";
    return NextResponse.redirect(url, 308);
  }

  if (ALIAS_HOSTS.has(host)) {
    const url = request.nextUrl.clone();
    url.protocol = "https:";
    url.hostname = CANONICAL_HOST;
    url.port = "";
    return NextResponse.redirect(url, 308);
  }

  if (isPreviewHost(host)) {
    const response = NextResponse.next();
    response.headers.set("X-Robots-Tag", "noindex, follow");
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
