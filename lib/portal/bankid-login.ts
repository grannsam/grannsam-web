/**
 * Resolve a verified BankID id_token into a Grannsam session, via the `bankid-login` edge function
 * in the app repo (`supabase/edge_functions/bankid-login/index.ts`).
 *
 * THE PORTAL NEVER PASSES `signup`. That function creates an account when — and only when — the
 * request carries a `signup: { email, community_id, preferred_language }` object. Omitting it means
 * an unknown personnummer comes back as `{ status: "new_user" }` and nothing is written. So the
 * portal can authenticate an existing admin but cannot bring an account into existence, cannot pick
 * someone's förening, and cannot be turned into a signup path by a UI mistake. Account creation
 * stays in the app, where the whole onboarding flow lives.
 */
import { supabaseConfig } from "./config";

export type BankIdAccount =
  /** The personnummer has no Grannsam account. Nothing was created. */
  | { status: "new_user" }
  /** Exchange `hashedToken` with `supabase.auth.verifyOtp` to obtain the session. */
  | { status: "found"; hashedToken: string; email: string };

export async function resolveBankIdAccount(idToken: string): Promise<BankIdAccount> {
  const { url, anonKey } = supabaseConfig();

  const response = await fetch(`${url}/functions/v1/bankid-login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
    },
    body: JSON.stringify({ id_token: idToken }),
    cache: "no-store",
  });

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const detail =
      payload && typeof payload === "object" && "error" in payload
        ? String((payload as { error: unknown }).error)
        : `HTTP ${response.status}`;
    throw new Error(`bankid-login refused the token: ${detail}`);
  }

  const body = (payload ?? {}) as { status?: unknown; hashed_token?: unknown; email?: unknown };

  if (body.status === "new_user") return { status: "new_user" };

  if (typeof body.hashed_token === "string" && typeof body.email === "string") {
    return { status: "found", hashedToken: body.hashed_token, email: body.email };
  }

  throw new Error("bankid-login returned a response this client does not understand");
}
