/**
 * Begin a BankID authentication: mint state/nonce/PKCE, remember them in httpOnly cookies, and
 * send the browser to Criipto.
 *
 * ALWAYS the QR flow. The `?metod=samma-enhet` switch that used to be here is gone along with the
 * button that reached it: same-device BankID hands off to a `bankid://` URL, and on a machine
 * without the BankID desktop program associated with the browser nothing happens at all — no
 * error, no fallback. Admins work on laptops where that program is usually absent, so the option
 * failed more often than it worked. `BANKID_ACR.sameDevice` is still exported for whenever this
 * grows real detection of the handler; until then, one route that always works beats two where one
 * silently does not.
 */
import { NextResponse } from "next/server";
import { BANKID_ACR, authorizeUrl, pkceChallenge, randomToken } from "@/lib/portal/criipto";
import { PORTAL_PATHS, portalUrl } from "@/lib/portal/config";
import { setOidcCookies } from "@/lib/portal/oidc-cookies";

export async function GET() {
  const state = randomToken();
  const nonce = randomToken();
  const verifier = randomToken();

  let target: string;
  try {
    target = authorizeUrl({
      redirectUri: portalUrl(PORTAL_PATHS.bankidCallback),
      state,
      nonce,
      codeChallenge: await pkceChallenge(verifier),
      acr: BANKID_ACR.qr,
    });
  } catch (error) {
    // Missing CRIIPTO_* configuration lands here. Say so in the log, not to the browser.
    console.error("[portal] could not build the Criipto authorize URL:", error);
    return NextResponse.redirect(portalUrl(`${PORTAL_PATHS.login}?fel=konfiguration`));
  }

  const response = NextResponse.redirect(target);
  setOidcCookies(response, { state, nonce, verifier });
  return response;
}
