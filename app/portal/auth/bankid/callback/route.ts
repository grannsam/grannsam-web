/**
 * Where Criipto returns after BankID. Turns the authorization code into a Grannsam session.
 *
 * Nothing here tells the browser why a sign-in failed beyond a coarse code in `?fel=`. The detail
 * goes to the server log. A login endpoint that explains itself precisely is an oracle: "no
 * Grannsam account for this personnummer" and "that account is not an admin" are different answers,
 * and a stranger should not be able to tell them apart.
 *
 * The Supabase client is bound to the response object this handler returns, rather than to
 * `cookies()`, so the session cookies `verifyOtp` produces are written onto the very redirect that
 * carries the browser onward. There is no second place they could be dropped.
 */
import { NextResponse, type NextRequest } from "next/server";
import { PORTAL_PATHS, portalUrl } from "@/lib/portal/config";
import { exchangeCodeForIdToken, verifyIdToken } from "@/lib/portal/criipto";
import { resolveBankIdAccount } from "@/lib/portal/bankid-login";
import { OIDC_COOKIE, clearOidcCookies } from "@/lib/portal/oidc-cookies";
import { portalSupabaseForMiddleware } from "@/lib/portal/supabase";

/** Criipto's OAuth error codes, reduced to something a Swedish sentence can be written about. */
function reasonFor(oidcError: string): string {
  if (oidcError === "access_denied") return "avbruten";
  return "inloggning";
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const response = NextResponse.redirect(portalUrl(PORTAL_PATHS.home));

  /** Finish on `path`, always clearing the single-use OIDC cookies. */
  const finish = (path: string) => {
    response.headers.set("Location", portalUrl(path));
    clearOidcCookies(response);
    return response;
  };

  const oidcError = params.get("error");
  if (oidcError) {
    console.warn("[portal] Criipto returned an error:", oidcError, params.get("error_description"));
    return finish(`${PORTAL_PATHS.login}?fel=${reasonFor(oidcError)}`);
  }

  const code = params.get("code");
  const state = params.get("state");
  const expectedState = request.cookies.get(OIDC_COOKIE.state)?.value;
  const nonce = request.cookies.get(OIDC_COOKIE.nonce)?.value;
  const verifier = request.cookies.get(OIDC_COOKIE.verifier)?.value;

  if (!code || !state || !expectedState || !nonce || !verifier) {
    // Usually a stale tab, a reloaded callback, or cookies blocked outright.
    console.warn("[portal] BankID callback arrived without a complete authentication in progress");
    return finish(`${PORTAL_PATHS.login}?fel=sessionen`);
  }

  if (state !== expectedState) {
    console.error("[portal] BankID callback state did not match the cookie — request rejected");
    return finish(`${PORTAL_PATHS.login}?fel=sessionen`);
  }

  try {
    const idToken = await exchangeCodeForIdToken({
      code,
      codeVerifier: verifier,
      redirectUri: portalUrl(PORTAL_PATHS.bankidCallback),
    });

    // Signature, issuer, audience and nonce. The edge function re-checks the first three; the
    // nonce is checked only here, and it is what ties this token to this browser's request.
    await verifyIdToken(idToken, nonce);

    const account = await resolveBankIdAccount(idToken);
    if (account.status === "new_user") {
      // A verified person with no Grannsam account. Deliberately not created — see bankid-login.ts.
      return finish(`${PORTAL_PATHS.noAccess}?orsak=inget-konto`);
    }

    const { client } = portalSupabaseForMiddleware(request, response);
    const { error } = await client.auth.verifyOtp({
      type: "magiclink",
      token_hash: account.hashedToken,
    });
    if (error) {
      console.error("[portal] verifyOtp failed after a successful BankID verification:", error);
      return finish(`${PORTAL_PATHS.login}?fel=inloggning`);
    }
  } catch (error) {
    console.error("[portal] BankID sign-in failed:", error);
    return finish(`${PORTAL_PATHS.login}?fel=inloggning`);
  }

  // The role gate lives on the pages, not here: being signed in and being allowed in are separate
  // states, and a member who authenticates correctly should land on an explanation, not an error.
  return finish(PORTAL_PATHS.home);
}
