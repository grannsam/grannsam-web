/**
 * The three short-lived cookies that carry one BankID authentication from start to callback.
 *
 * All httpOnly: the browser never needs to read them, and the nonce in particular is what proves
 * the returned id_token belongs to the request this browser made. `SameSite=Lax` is sufficient and
 * deliberate — the callback is a top-level GET navigation, which Lax permits (see criipto.ts for
 * why the flow was chosen to keep it that way).
 */
import type { NextResponse } from "next/server";
import { PORTAL_HOST } from "./config";

export const OIDC_COOKIE = {
  state: "grannsam_portal_oidc_state",
  nonce: "grannsam_portal_oidc_nonce",
  verifier: "grannsam_portal_oidc_verifier",
} as const;

/** BankID itself times out long before this; 10 minutes is slack, not a session. */
const MAX_AGE_SECONDS = 600;

const isLocal = PORTAL_HOST.startsWith("localhost") || PORTAL_HOST.startsWith("127.0.0.1");

export function setOidcCookies(
  response: NextResponse,
  values: { state: string; nonce: string; verifier: string },
) {
  for (const [key, name] of Object.entries(OIDC_COOKIE) as [keyof typeof OIDC_COOKIE, string][]) {
    response.cookies.set(name, values[key], {
      httpOnly: true,
      secure: !isLocal,
      sameSite: "lax",
      path: "/",
      maxAge: MAX_AGE_SECONDS,
    });
  }
}

/** Single-use: clear them as soon as the callback has read them, success or failure. */
export function clearOidcCookies(response: NextResponse) {
  for (const name of Object.values(OIDC_COOKIE)) {
    response.cookies.set(name, "", { httpOnly: true, secure: !isLocal, path: "/", maxAge: 0 });
  }
}
