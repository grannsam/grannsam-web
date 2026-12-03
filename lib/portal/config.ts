/**
 * Admin portal configuration.
 *
 * WHERE THIS LIVES. The portal is a React app-router section of this repo served at its own host
 * (`PORTAL_HOST`). `middleware.ts` rewrites that host's `/` to `/portal`, so the files live under
 * `app/portal/**` but are reachable at the subdomain root — a link to `/login` inside the portal
 * resolves to `app.grannsam.nu/login`.
 *
 * Why this shape rather than two Vercel projects: one repo keeps `lib/`, the design language and a
 * single deploy pipeline shared with the marketing site, while its own host keeps the Supabase
 * session cookie, the robots rules and the React tree off `www`'s origin. Deploying it needs only a
 * DNS record plus the domain added to the existing Vercel project — no second project to configure.
 *
 * The rest of this repo renders HTML from route handlers (`app/om-oss/route.ts` → `lib/render-*`).
 * The portal deliberately does not: it is a stateful, authenticated application, and that paradigm
 * does not stretch to one.
 */

/** The host the portal answers on. Overridable so previews and local dev can differ. */
export const PORTAL_HOST = process.env.PORTAL_HOST ?? "app.grannsam.nu";

/** Internal prefix under `app/`. Never appears in a URL the user sees — middleware adds it. */
export const PORTAL_BASE = "/portal";

/** Host-relative paths, i.e. what you put in a `href`. */
export const PORTAL_PATHS = {
  home: "/",
  login: "/login",
  /** Signed in with BankID, but the account is not an admin. */
  noAccess: "/ingen-atkomst",
  bankidStart: "/auth/bankid/start",
  bankidCallback: "/auth/bankid/callback",
  signOut: "/auth/signout",
} as const;

/** Absolute URL on the portal host. Criipto needs the callback as an absolute `redirect_uri`. */
export function portalUrl(path: string): string {
  const scheme = PORTAL_HOST.startsWith("localhost") ? "http" : "https";
  return `${scheme}://${PORTAL_HOST}${path}`;
}

/**
 * Read a required environment variable, or fail loudly at the point of use.
 *
 * Deliberately not validated at module load: this file is imported by middleware, which runs on
 * every request to the marketing site too, and a missing portal secret must not take `www` down.
 */
export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. The admin portal cannot start without it — see .env.example.`,
    );
  }
  return value;
}

export const supabaseConfig = () => ({
  url: requiredEnv("NEXT_PUBLIC_SUPABASE_URL"),
  anonKey: requiredEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
});

export const criiptoConfig = () => ({
  domain: requiredEnv("CRIIPTO_DOMAIN"),
  clientId: requiredEnv("CRIIPTO_CLIENT_ID"),
  /**
   * Optional. Criipto's discovery document advertises only `client_secret_basic`,
   * `client_secret_post` and `private_key_jwt` for the token endpoint, but a public client with
   * PKCE is also accepted. Set this if the application is registered as confidential; leave it
   * unset to exchange the code with PKCE alone.
   */
  clientSecret: process.env.CRIIPTO_CLIENT_SECRET || null,
});
