/**
 * BankID via Criipto, as an OpenID Connect authorization-code flow with PKCE.
 *
 * WHY CODE+PKCE AND NOT `response_type=id_token`. Criipto also supports an implicit flow with
 * `response_mode=form_post`, which looks simpler — no token exchange. It is a trap here. A
 * `form_post` response reaches our callback as a cross-site POST, and a `SameSite=Lax` cookie is
 * not sent on one, so the `state`/`nonce` cookies this flow depends on would silently be missing.
 * The fix would be `SameSite=None; Secure`, which then cannot be set at all over plain http and
 * breaks local development. The code flow's callback is a top-level GET, where `Lax` cookies are
 * sent, so the same code path works in dev and in production. The id_token also never appears in a
 * URL, which keeps it out of logs and `Referer` headers.
 *
 * The token exchange is done server-side in a route handler, so if the Criipto application is
 * registered as confidential we can authenticate with its secret; if it is public, PKCE alone
 * carries the flow. `criiptoConfig().clientSecret` decides, and both work.
 *
 * ACR. `urn:grn:authn:se:bankid:another-device:qr` is the QR flow: Criipto renders a QR code, the
 * user scans it with the BankID app on their phone and authenticates there. That is the flow asked
 * for. `same-device` (BankID on the machine the browser is on) and the unqualified
 * `urn:grn:authn:se:bankid` (Criipto asks the user which) are both live on this tenant and are
 * exposed here so a later slice can offer the choice.
 */
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { criiptoConfig } from "./config";

export const BANKID_ACR = {
  /** Criipto shows a QR code; the user scans it with the BankID app. */
  qr: "urn:grn:authn:se:bankid:another-device:qr",
  /** BankID on the same device as the browser. */
  sameDevice: "urn:grn:authn:se:bankid:same-device",
  /** Let Criipto ask the user which of the two they want. */
  choose: "urn:grn:authn:se:bankid",
} as const;

export type BankIdAcr = (typeof BANKID_ACR)[keyof typeof BANKID_ACR];

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 32 random bytes, base64url — used for `state`, `nonce` and the PKCE verifier. */
export function randomToken(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/**
 * Where to send the browser to start a BankID authentication.
 *
 * `prompt=login` matters: without it Criipto may reuse an existing session at the broker and return
 * an id_token without the user touching BankID at all. An admin portal should make every sign-in a
 * real authentication.
 */
export function authorizeUrl(params: {
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  acr?: BankIdAcr;
}): string {
  const { domain, clientId } = criiptoConfig();
  const url = new URL(`https://${domain}/oauth2/authorize`);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", "openid");
  url.searchParams.set("acr_values", params.acr ?? BANKID_ACR.qr);
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "login");
  return url.toString();
}

export async function exchangeCodeForIdToken(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<string> {
  const { domain, clientId, clientSecret } = criiptoConfig();

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: clientId,
    code_verifier: params.codeVerifier,
  });
  if (clientSecret) body.set("client_secret", clientSecret);

  const response = await fetch(`https://${domain}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
  });

  if (!response.ok) {
    // The body can name the real cause (`invalid_client` when a secret is required and missing,
    // `invalid_grant` on a replayed code). Log it; never return it to the browser.
    const detail = await response.text().catch(() => "");
    throw new Error(`Criipto token exchange failed (${response.status}): ${detail.slice(0, 500)}`);
  }

  const payload: unknown = await response.json();
  const idToken = (payload as { id_token?: unknown } | null)?.id_token;
  if (typeof idToken !== "string" || !idToken) {
    throw new Error("Criipto token response contained no id_token");
  }
  return idToken;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function jwkSet(domain: string) {
  // `createRemoteJWKSet` caches and rate-limits internally, so it is kept for the life of the
  // process rather than rebuilt per request.
  jwks ??= createRemoteJWKSet(new URL(`https://${domain}/.well-known/jwks`));
  return jwks;
}

/**
 * Verify the id_token's signature, issuer, audience and nonce.
 *
 * The `bankid-login` edge function verifies signature, issuer and audience again on its side, and
 * that is the check that actually guards account access. This one is not redundant: it is the only
 * place the **nonce** is checked, which is what ties this token to the authorization request this
 * browser started, and it lets the portal reject a bad token before handing anything to Supabase.
 */
export async function verifyIdToken(idToken: string, expectedNonce: string): Promise<JWTPayload> {
  const { domain, clientId } = criiptoConfig();
  const { payload } = await jwtVerify(idToken, jwkSet(domain), {
    issuer: `https://${domain}`,
    audience: clientId,
    clockTolerance: 60,
  });

  if (payload.nonce !== expectedNonce) {
    throw new Error("id_token nonce did not match the authorization request");
  }
  return payload;
}
