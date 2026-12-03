# Admin portal (`app.grannsam.nu`)

A web interface for **BRF admins and Grannsam staff**. Regular members are refused in this version;
the portal is expected to open to them later, which is why the gate is written as a role check and
not as a hidden URL.

Everything else in this repo renders HTML strings from route handlers (`app/om-oss/route.ts` →
`lib/render-legal.ts`). The portal does not: it is a stateful authenticated application and that
paradigm does not stretch to one. It lives under `app/portal/**` with its own CSS and React tree.

## The thing worth knowing first

**The portal adds no privilege of its own.** The permission model already exists in Postgres, and
has since the baseline schema:

```sql
announcements_insert/update/delete   (auth_user_is_admin() AND community_id = auth_user_community_id())
                                      OR auth_user_is_super_admin()
profiles_select/update/delete        auth_user_is_admin_in_community(community_id) OR super_admin
reports_update                       auth_user_is_admin() OR auth_user_is_super_admin()
communities_insert                   WITH CHECK (auth_user_is_super_admin())
documents_*                          same admin-or-super shape
```

The portal talks to Supabase as the **signed-in user**, with the public anon key, so those policies
govern it exactly as they govern the mobile app. A BRF admin reaches their own förening and nothing
else; a superadmin reaches the platform; a member reaches nothing the portal offers. Creating a
förening is already restricted to superadmins by `communities_insert`.

Consequences worth stating:

- There is **no service-role client in this repo**, and there should not be. If a feature appears to
  need one, the missing piece is a policy or an RPC in the app repo, not a bypass here.
- The admin gate in `lib/portal/session.ts` is a **courtesy, not the boundary**. Delete it and RLS
  still refuses a member every write. What it buys is an honest screen instead of a wall of failed
  requests.
- v1 needed **no migrations and no new edge functions**.

## Sign-in

BankID through Criipto, as an OpenID Connect authorization-code flow with PKCE.

```
/auth/bankid/start      mint state + nonce + PKCE verifier → httpOnly cookies → redirect to Criipto
Criipto                 QR code (urn:grn:authn:se:bankid:another-device:qr), user scans, authenticates
/auth/bankid/callback    verify state → exchange code for id_token → verify signature/issuer/
                         audience/nonce → POST id_token to the `bankid-login` edge function →
                         verifyOtp(hashed_token) → session cookies → /
```

Three decisions in there that are not arbitrary:

**Code flow, not `response_type=id_token` + `form_post`.** The implicit variant looks simpler — no
token exchange — and is a trap. A `form_post` response arrives as a cross-site POST, and a
`SameSite=Lax` cookie is not sent on one, so the `state`/`nonce` cookies the flow depends on would
silently be missing. Fixing that needs `SameSite=None; Secure`, which cannot be set over plain http
and so breaks local development. The code flow's callback is a top-level GET, where `Lax` cookies
are sent, so one code path works in dev and in production — and the id_token never appears in a URL,
keeping it out of logs and `Referer` headers.

**The nonce is checked here and nowhere else.** `bankid-login` re-verifies signature, issuer and
audience, and that is the check that actually guards account access. It does not check the nonce,
which is what ties a token to the authorization request *this browser* started. So
`verifyIdToken()` is not redundant duplication.

**The portal never passes `signup`.** `bankid-login` creates an account only when the request
carries `signup: { email, community_id, preferred_language }`. Omitting it means an unknown
personnummer returns `{ status: "new_user" }` and nothing is written. The portal can therefore
authenticate an existing admin but cannot bring an account into existence, cannot pick someone's
förening, and cannot be turned into a signup path by a UI mistake. Onboarding stays in the app.

Error copy is deliberately coarse. `?fel=` carries a category; "no Grannsam account for this
personnummer" and "that account is not an admin" must not be distinguishable from outside. Causes go
to the server log.

## Hosting

One repo, one Vercel project, its own host. `middleware.ts` rewrites requests on `PORTAL_HOST` from
`/x` to `/portal/x`, so `app/portal/**` answers at the subdomain root. `/portal/*` on `www` is
redirected to the portal host — one surface, one origin, one cookie jar. Preview deployments have no
subdomain, so the raw `/portal` path stays reachable on `*.vercel.app`.

The middleware also refreshes the Supabase session on portal requests. This is load-bearing: Server
Components cannot write cookies, so without it an expired access token would leave an admin looking
signed out until they reloaded twice.

## Deploying it the first time

1. **DNS** — `app.grannsam.nu` CNAME to Vercel; add the domain to this project.
2. **Criipto** — register `https://app.grannsam.nu/auth/bankid/callback` as a redirect URI on
   application `urn:my:application:identifier:875799`. Until this is done, `/auth/bankid/start`
   redirects to Criipto and Criipto rejects the request. **This is the one step that cannot be done
   from this repo.**
3. **Env** — `PORTAL_HOST`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `CRIIPTO_DOMAIN`, `CRIIPTO_CLIENT_ID`, and `CRIIPTO_CLIENT_SECRET` only if the Criipto
   application is confidential. See `.env.example`.
4. Point previews at the **dev** Supabase project (`tgsqizqccxzqktuadecb`) and production at prod
   (`yikpinfalzamshlcyxcs`).

## Built, and not yet built

| | |
|---|---|
| BankID sign-in, session, admin/superadmin gate | ✅ |
| Shell with the app's admin navigation | ✅ |
| Home — read-only counts for the admin's förening | ✅ |
| Anslag (announcements CRUD) | — |
| Medlemmar (member management) | — |
| Ärenden (reported issues) | — |
| Chattar | — |
| Föreningar (superadmin: create a community) | — |

Unbuilt nav items render as a dimmed row marked "Snart" rather than a link. A nav that promises a
page and delivers a 404 is worse than one that admits the page is not there, and stub pages would
only have to be written, reviewed and deleted.

## Open questions

- **Does the Criipto application accept both native and web redirect URIs?** The plan assumes yes.
  If it has to be a separate application, `bankid-login` must accept a second audience — a prod
  edge-function deploy, and the only change to the app repo this feature would need.
- **Session length.** Supabase defaults are in force; BankID is re-done on every sign-in
  (`prompt=login`). Whether an admin session should be shorter than a member's is undecided.
- **Swedish only.** The app is sv/en. The portal is sv, with no i18n scaffolding yet — cheap to add
  before there is copy to migrate, expensive after.
