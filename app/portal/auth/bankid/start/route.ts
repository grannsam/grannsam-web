/**
 * Begin a BankID authentication: mint state/nonce/PKCE, remember them in httpOnly cookies, and
 * send the browser to Criipto.
 *
 * `?metod=samma-enhet` switches from the QR flow to BankID on this device. Anything else, including
 * nothing, gets the QR flow.
 */
import { NextResponse, type NextRequest } from "next/server";
import { BANKID_ACR, authorizeUrl, pkceChallenge, randomToken } from "@/lib/portal/criipto";
import { PORTAL_PATHS, portalUrl } from "@/lib/portal/config";
import { setOidcCookies } from "@/lib/portal/oidc-cookies";

export async function GET(request: NextRequest) {
  const acr =
    request.nextUrl.searchParams.get("metod") === "samma-enhet"
      ? BANKID_ACR.sameDevice
      : BANKID_ACR.qr;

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
      acr,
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
