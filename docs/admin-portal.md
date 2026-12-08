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

**QR only.** A second button offered "BankID på den här enheten" (`same-device`) and is gone.
Same-device hands off to a `bankid://` URL; on a machine without the BankID desktop program
associated with the browser, nothing happens at all — no error, no fallback, a dead page. Admins
work on laptops where that program is usually absent, so it failed more often than it worked, and a
login screen with a button that sometimes does nothing is worse than one with a single button that
always works. `BANKID_ACR.sameDevice` is still exported for whenever this grows real detection of
the handler. The login page now spells out the three steps, because an admin who has only ever
used BankID by tapping a link does not necessarily know to press the QR symbol in the app.

Three further decisions that are not arbitrary:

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

## Running it locally

```bash
npm run dev          # NOT `npm run start` — that is `next start`, which serves a production build
# → http://localhost:3000/login
```

**It must be port 3000.** Criipto matches `redirect_uri` exactly, and `localhost:3000` is what is
registered — measured 2026-12-04, with `:3001` rejected outright:

```
redirect_uri 'http://localhost:3001/auth/bankid/callback' is not registered
on client_id 'urn:my:application:identifier:875799'
```

`.env.local` (gitignored) needs `PORTAL_HOST=localhost:3000` **with the port**. The port is
load-bearing twice over: `portalUrl()` puts it in the absolute `redirect_uri`, and `middleware.ts`
strips the port off the `Host` header before comparing, so `PORTAL_HOST` is reduced to the same
shape there. Before that reduction existed, `"localhost" === "localhost:3000"` was never true and
the portal was simply unreachable in development, with the `/portal` fallback then redirecting to a
malformed host.

The other values are the dev Supabase project and the same Criipto application the app uses —
`.env.example` lists them.

### What the first live sign-in established

A real BankID authentication on 2026-12-04 went all the way through the code exchange, the JWKS
signature/issuer/audience verification, the nonce check and the `bankid-login` call, and stopped at
the account lookup. Three things that were open questions before it:

- **Application `875799` is a public client.** The token exchange succeeded with **PKCE alone**, no
  `CRIIPTO_CLIENT_SECRET` set. Criipto's discovery document advertises only `client_secret_basic`,
  `client_secret_post` and `private_key_jwt` for the token endpoint — not `none` — so this was
  genuinely uncertain and is worth not re-deriving. A confidential client would have answered
  `invalid_client` and landed the browser on `/login?fel=inloggning`.
- **One application serves both native and web.** Adding the portal's web callback alongside the
  app's native ones did not disturb the mobile flow, and keeping the same `client_id` is what keeps
  the id_token `aud` equal to the value `bankid-login` verifies against.
- **BankID is production for both backends, and cannot be otherwise today.** There is one Criipto
  tenant (`grannsam.idura.broker`) shared by dev and prod, on production BankID. So a sign-in
  against the dev backend is still a real authentication with a real personnummer; only the account
  lookup behind it is dev. See *Open questions*.

### Signing in as yourself on dev

Expect `/ingen-atkomst?orsak=inget-konto` on a first attempt. It is not a bug: as of 2026-12-04 only
three dev profiles have a BankID linked at all, and `bankid-login` writes that link **only** on the
`signup` path, when it creates the auth user. Nothing attaches a BankID to an account that already
exists, so an account made through the email path has none.

Two ways to get in, both dev-only:

1. **Link your BankID to your existing dev profile.** The stored value is
   `HMAC-SHA256(ssn, PERSONNUMMER_PEPPER)` as lowercase hex — see `hashPersonalNumber()` in the app
   repo's `supabase/edge_functions/bankid-login/index.ts`. Read the pepper from the dev project's
   edge-function secrets, then:

   ```bash
   PNR=<12 digits, YYYYMMDDNNNN, no hyphen> PEPPER='<pepper>' node -e \
     "console.log(require('crypto').createHmac('sha256',process.env.PEPPER).update(process.env.PNR).digest('hex'))"
   # then, in the app repo:
   bash scripts/psql.sh dev -c "update profiles_private set bankid_personal_number = '<hash>' where id = '<your profile id>';"
   ```

   The 12-digit form matters: Criipto's `ssn` claim has no hyphen, and a different format hashes to
   a different value and misses the lookup silently, showing the same `inget-konto` page.

2. **Do a fresh BankID signup in the dev app** under a spare email, which exercises the real linking
   path, then set `is_admin` on the profile it creates.

Add `is_super_admin` to whichever profile you use if you want the super-admin surfaces.

## Hosting

One repo, one Vercel project, its own host. `middleware.ts` rewrites requests on `PORTAL_HOST` from
`/x` to `/portal/x`, so `app/portal/**` answers at the subdomain root. `/portal/*` on `www` is
redirected to the portal host — one surface, one origin, one cookie jar. Preview deployments have no
subdomain, so the raw `/portal` path stays reachable on `*.vercel.app`.

The middleware also refreshes the Supabase session on portal requests. This is load-bearing: Server
Components cannot write cookies, so without it an expired access token would leave an admin looking
signed out until they reloaded twice.

## Deploying it the first time

**Production was done on 2026-12-06** — `app.grannsam.nu` resolves, PR #18 is merged, and the
first superadmin is set. The steps stay here because they are what the *next* backend needs, and
because steps 5 and 6 are the two that `db push` will never do for you.

1. **DNS — done.** `app.grannsam.nu` is a CNAME to Vercel, added to this project as a Production
   domain. `grannsam.nu` is hosted at Hurricane Electric (`ns1.he.net`), not Vercel, so Vercel
   cannot create the record itself — a human adds it there, and the target is per-project, so add
   the domain in Vercel *first* and copy the target it shows.
2. **Criipto — done (2026-12-04).** `https://app.grannsam.nu/auth/bankid/callback` and
   `http://localhost:3000/auth/bankid/callback` are registered on application
   `urn:my:application:identifier:875799`, via Idura. This was the one step that cannot be done from
   this repo; any *further* callback URL (a fixed staging host, another dev port) needs the same
   request to them, because matching is exact.
3. **Env** — `PORTAL_HOST`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `CRIIPTO_DOMAIN`, `CRIIPTO_CLIENT_ID`, `PORTAL_EXPECTED_SUPABASE_REF` (production only — see
   step 4), and optionally `CRM_REPLY_TO`. **No
   `CRIIPTO_CLIENT_SECRET`** — the application is a public client (measured; see above). See
   `.env.example`. The Supabase and Criipto values are the same ones the app ships with, in the app
   repo's `eas.json` under `build.production.env` (prod) and `build.preview.env` (dev).
   `NEXT_PUBLIC_*` values are **inlined at build time**, not read at runtime, and Vercel rebuilds on
   a push to `main` — not on an env var change. So set them *before* the merge, and after editing
   one later, redeploy by hand or the old value keeps being served.

4. Point previews at the **dev** Supabase project (`tgsqizqccxzqktuadecb`) and production at prod
   (`yikpinfalzamshlcyxcs`).

   **This is the only thing that distinguishes a dev portal from a production one.** Same code, same
   Criipto application, same BankID — two environment variables decide which database an admin is
   administering. A production deploy carrying dev's URL and anon key would sign people in happily
   and show them the wrong förening's members. There are no hardcoded project refs anywhere in this
   repo, by design, so the environment is the whole of the configuration.

   Which is why **the sidebar warns when the portal is pointed somewhere it should not be** — and
   says nothing when it is not. `PORTAL_EXPECTED_SUPABASE_REF` carries the expectation and only
   production sets it; `backendNotice()` in `lib/portal/backend.ts` compares it against the ref
   derived from `NEXT_PUBLIC_SUPABASE_URL`. Match, and there is no chip at all. No expectation set,
   and an amber **Testmiljö** chip appears, with the ref in its `title`. Expectation set and not
   matched, and a red **Fel databas** chip shows the ref actually in use. Superadmins only.

   The first version printed the raw project ref for every superadmin and left the verdict to the
   reader. That was **wrong about who the readers are**: `is_super_admin` is not "engineer", it is
   Grannsam staff, and a 20-character identifier in grey monospace sat in front of people doing
   outreach all day while telling them nothing they could act on. The one person who could act on it
   only ever looks at deploy time. Hence the inversion — silence when right, loud when wrong — which
   also makes the signal stronger, because a mismatch now has to be noticed rather than compared.

   Still no project ref in this repo: the expectation is configuration, like the URL it is checked
   against, and lives in the same place. Being server-only it is read per request rather than
   inlined at build time, so a typo is corrected without a rebuild. An **unset** expectation means
   "assume this is not production" — a new environment gets the amber chip until someone says
   otherwise, which fails in the safe direction. The comparison is case-insensitive, because a DNS
   host is, and a false "wrong database" would teach everyone to ignore the chip.

5. **Before anyone can use the staff surfaces**, at least one profile on the *production* backend
   needs `is_super_admin = true` — `/foreningar` and `/crm` answer 404 to everyone else, and nothing
   in the portal can grant the first one. Check it on prod before announcing the URL.

6. **`/crm` needs its own data.** The `crm_*` tables arrive with the migrations, but the 36 imported
   föreningar are a seed file that `db push` does not apply (`supabase/seed/ursvik_crm_import.sql`,
   run-once — its contact inserts have no `on conflict`). And the seeded email template on prod will
   be the migration's original text, not whatever has since been edited on dev: migrations carry
   schema, not rows. The first-outreach subject and HTML live in `lib/portal/crm-email/`.

## Built, and not yet built

| | |
|---|---|
| BankID sign-in, session, admin/superadmin gate | ✅ |
| Shell with the app's admin navigation | ✅ |
| Home — read-only counts, and what is waiting for a human | ✅ |
| Anslag — create, edit, delete, pin/unpin | ✅ |
| Medlemmar — approve, reject, reset, admin on/off, ban/unban, superadmin on/off | ✅ |
| Ärenden — take, resolve, put down, reopen, images | ✅ |
| Chattar — read every thread you are in, reply, unread marking | ✅ |
| Föreningar — superadmin: list, create, edit | ✅ |
| CRM — superadmin: outreach pipeline, contacts, templates, timeline | ✅ |

What is deliberately NOT here: sending images or files in a chat (needs an upload to the private
`chat-images` bucket plus `metadata.image_path`, and a row the app cannot render is worse than no
feature); deleting accounts (only `delete-account`, see below); creating chats (the app and the
`create_chat_for_report` trigger own that); renaming or moving a member (the trigger permits a super
admin to, but the app offers it nowhere, so the portal would be inventing a capability).

Unbuilt nav items render as a dimmed row marked "Snart" rather than a link. A nav that promises a
page and delivers a 404 is worse than one that admits the page is not there, and stub pages would
only have to be written, reviewed and deleted.

## CRM (`/crm`) — staff only

The `crm_*` tables arrived in the app repo on 2026-12-04 as
`supabase/migrations/20261205002000_portal_crm_mvp.sql` (PR #346), whose header says they are
"consumed by grannsam-web /crm". This is that consumer: `crm_accounts` (BRF prospects),
`crm_contacts` (their addresses), `crm_email_templates` and `crm_outreach_events` (an append-only
timeline). All four are superadmin-only through `auth_user_is_super_admin()`, and the pages answer
`notFound()` to a BRF admin — the same rule as Föreningar, because a 404 says "no such page for you"
without confirming what is behind it.

**The first mail is sent from the portal.** Subject, plain text and HTML live in
`lib/portal/crm-email/` and change by commit. `/crm` can send that mail to the marked föreningar in
"Att kontakta", and `/crm/<id>` can send it to one. Resend has to return an id before a row is
written to `crm_outreach_events`, and that row stores the Resend id in `message_id`. "Redan skickat
från annat håll" records a mail that left through someone's own client and does not send anything.
A one-off text mail can be typed on the detail page and is sent the same way. There is no screen
for editing templates.

**Three independent reasons not to write to a förening**, all checked in one place
(`outreachBlock` in `lib/portal/crm.ts`) because the one that gets forgotten is the one that mails a
board who asked us to stop: `email_opt_out` (they asked), `do_not_market` (we decided — the first
import flagged 14 of 36 this way) and having no contact whose `email_status` is `active`. When any
of them is true the compose section is replaced by the reason, in red, and `recordOutreach` refuses
the write as well, so a stale tab cannot get around it.

**A bounce is not a reply, and neither is an out-of-office.** `REPLY_OUTCOME` in
`lib/portal/crm.ts` carries a `human` flag, and only a human reply sets `has_replied` and
`last_reply_at`. Counting a mail server as a reply would quietly inflate every reply rate the
pipeline exists to measure. An opt-out or a bounce also marks the *address*, not just the förening,
so the next campaign cannot offer a dead or unwelcome contact as a valid choice.

**`outreach_count` is counted, not incremented.** Nothing in the schema maintains it, and
read-add-write would race. After each send the portal sets it to the number of `email_sent` events
the account has — the events table is append-only and is the truth, so two people recording sends at
once converge on the right number instead of losing one.

**The primary-contact flag moves in two steps, in one order.**
`crm_contacts_one_primary_per_account` is a unique partial index, so there is no upsert for it: the
old primary is cleared *before* the new one is set. The other order is a guaranteed 23505. PostgREST
gives no transaction here, so the failure mode is an account briefly with no primary — visible,
harmless, fixed by clicking again — rather than an error with the old flag still set and the user
believing it moved.

**The views are the UI.** Five pills across the top — Att kontakta, Svar, Kontaktade, Ej utskick,
Alla — each carrying its own count, which is why there is no separate row of stat cards. A flat list
sorted by name makes "who do I write to next" a reading exercise; the pills answer it in one click.
"Att kontakta" is the send list: each reachable förening starts checked, and the button sends the
designed mail.

### Where the 36 föreningar came from

`/crm` reads `do_not_market`, `do_not_market_reason` and `verification_status`, which are not in
PR #346. They arrived with `20261205004500_portal_crm_marketing_flags.sql`. Both migrations are on
the app repo's `main` and applied to dev and prod — `scripts/check-parity.sh` was clean on
2026-12-06, 705 dev objects against 706 prod (+1 allowlisted).

The rows are not a migration. They are `supabase/seed/ursvik_crm_import.sql` in the app repo — 36
`crm_accounts` and 34 `crm_contacts` — whose first line names its source:

```sql
-- Ursvik CRM import from ursvik-brf-2026-11-26.xlsx
```

**That xlsx is in neither repo.** It is not tracked in git and not on disk, so the generated SQL is
the only surviving artifact and each row's `notes` column is the only record of where its org
number, address and verdict came from. Those notes are detailed — SCB registered address, confirmed
property address, `FtgStat`, the sources consulted (Allabrf, Hemnet, Hittabrf, OSM, the förening's
own site) and an explicit `SCB_vs_sajt` verdict — and they grade their own confidence instead of
papering over a gap: one row records `sajt ej nåbar … Kräver webbläsarkontroll`, another argues that
Lusa's "Lilla Ursvik" area tag is wrong against the street addresses. But the spreadsheet was
assembled from public web sources rather than a registry extract, and `verification_status` is that
research's own grade: 31 `confirmed`, 1 `probable`, 4 `excluded`.

The four `excluded` rows are name-collision false positives — föreningar on **Ursviksvägen** in
central Sundbyberg, which is a street, not the Ursvik district. They were kept rather than deleted
so the next import does not rediscover them, which is also why **"Alla" is not a prospect list.**
"Att kontakta" is.

`do_not_market` is true on 14 of the 36, and those 14 are exactly the 14 with nothing mailable:
7 have no contact row at all, 7 have only `opted_out` addresses. No row is blocked and reachable,
none reachable and blocked, so there is nothing to reconcile by hand. Five of the 14 carry
`Markerad AnvandEjForUtskick i Ursvik-underlaget` — the spreadsheet had an explicit do-not-mail
column and it was honoured.

**The seed is only half idempotent.** All 36 account inserts carry
`on conflict (org_number) … do update`, so a second run updates them. All 34 contact inserts have no
`on conflict` at all, so a second run duplicates every address. `db push` does not apply it; it is
run once per backend, by hand, from the app repo:

```bash
bash scripts/psql.sh prod -f supabase/seed/ursvik_crm_import.sql
```

### Still open on the CRM

- **`get_advisors` has not run against the `crm_*` DDL.** The app repo's CLAUDE.md requires
  `get_advisors(security)` and `(performance)` after any schema or RLS change. Parity is clean and
  all four tables are superadmin-only through `auth_user_is_super_admin()`, but the advisor pass
  itself is outstanding and needs a session with the Supabase MCP server connected.
- **Prod's template is not dev's.** The hashes differ: prod carries the migration's original text,
  dev's was edited during testing. Migrations carry schema, not rows, so `/crm/mallar` is the only
  way to bring prod's wording up to date — and the body signs as Bernard by name, which is wrong the
  moment somebody else sends from it.
- **Nine föreningar have contacts but no primary.** `reachable()` falls back to the first `active`
  address, so nothing breaks; but for a förening with both `styrelsen@` and a board member's
  personal address, which one the draft picks is arbitrary until someone clicks "Gör primär".
- **Bounces and opt-outs are hand-logged.** There is no delivery or bounce webhook, so the pipeline
  knows only what an admin tells it. `crm_outreach_events.message_id` is the hook for the day a real
  sender exists.

## How the pages are built

**Server Components, Server Actions, and no client bundle to speak of.** Every page is a Server
Component; every mutation is a Server Action reached by a plain `<form action={…}>`. The only Client
Component in the portal is the nav, and only because it reads `usePathname()` to highlight the
current section.

**An action reports back by redirecting with a code.** `?ok=anslag-skapat`, `?fel=egen-profil`, and
`lib/portal/feedback.ts` maps the code to a Swedish sentence. The alternative, `useActionState`,
would turn every page with a form into a Client Component, ship React state to the browser for a
result the server already has, and stop working without JavaScript. A redirect also leaves a URL
that is safe to reload — the POST is not re-submitted — and an unknown code renders nothing rather
than echoing the query string back onto the page.

### What notifies, and which side writes it

The portal started out writing rows and saying nothing. Every surface where it acts on behalf of a
förening has now been checked against the app's equivalent, because the failure mode is invisible
from the portal: the admin sees success, and nobody else hears anything.

**One rule decides every case.** A notification exists only if something inserts into
`notificationsv2`. Exactly ONE trigger on a source table does that —
`trigger_notify_member_thread_message` on `messages`, from the app repo's `20261112190000`, scoped
to the two member-thread chat kinds. Everything else that writes `notificationsv2` is a fan-out
trigger **on `notificationsv2` itself**. So for every other event the client is the only writer,
and the portal is a client.

| portal action | notifies | who writes it |
|---|---|---|
| publish an anslag | the förening | portal (`notify.ts`) |
| pin an anslag | the förening | portal — unpinning does not, as in the app |
| approve a member | the board **and the member** | portal — two rows, see below |
| reject a member | the board | portal |
| ban a member | the board | portal |
| take / resolve / put down an ärende | the filer, by chat message **and** notification | portal (`report-chat.ts`) |
| message in Ärende / Styrelsen / Aktivitet | the other party, the board, the owner + participants | portal (`chat-notify.ts`) |
| message in Medlem ↔ styrelsen / Styrelsemedlem | the other participants | **the database** |
| reopen an ärende | nobody | — the app has no reopen at all |
| make/remove admin, super admin, reset decision | nobody | — the app notifies for none of these |
| anything in `/crm` | nobody | — no member side exists |
| create or edit a förening | nobody | — no app event exists |

The "nobody" rows are as deliberate as the others. Matching the app includes matching where the app
says nothing, and the portal does not get to invent a notification the product has never sent — a
rejection delivered as a push, with no context and nobody to reply to, is a product decision rather
than a missing insert.

**Approving someone writes two rows, and that is not redundancy.** `user_approval` is the board's
audit line; `user_approved_self` is the only row the new neighbour ever receives. Before it existed
here, approving from the portal let someone into their förening without telling them. Worth knowing
that `handle_new_user` seeds `user_approval` and `user_denied` as `enabled = false` for every
profile — so the board's audit lines are opt-in and normally fan out to nobody, while
`user_approved_self` has no seeded row at all and therefore defaults to enabled.

**`icon` is per category, not per event.** `getNotificationIcon` looks the event's template up and
returns its *category's* icon. That is why an announcement is `clipboard` (category ACTIVITIES)
rather than anything announcement-shaped, member decisions are `shield` (ADMIN) and ärende messages
are `flag` (REPORTS). Reading it off the stored rows is the only way to get this right.

**An `individual` row is the one case the portal must check preferences itself.** Nothing fans it
out, so nothing downstream consults `notification_preferences`, so the check has to happen in the
caller. Fallbacks: no stored preference means enabled, and a failed lookup means enabled. Erring
towards sending is deliberate.

The check calls `notification_event_enabled(profile_id, event_type)` and does **not** read the
table, because the table is no longer readable. It was `SELECT USING (true)` — every signed-in
account could read everyone's notification settings across every förening — and this check was the
only cross-user reader anywhere, the app included. The app repo's `20261208200000` scoped the policy
to own-rows and added that function: SECURITY DEFINER, one boolean, never the row, and entitled, so
it answers truthfully only to the owner, a super admin, or an admin of that profile's community and
returns the default to anyone else. Either deploy order is safe — against a backend without the
function the RPC fails, which lands on the same "enabled" fallback.

**Closing an ärende was never just a status change.** The app also creates the support chat if it
does not exist, adds the filer and the admin to it, and writes a canned message in the FILER's
language. The portal wrote four columns, so a resident whose case was closed from the portal had no
message, no notification, and — if the case was also taken from the portal — no chat to reply in.
Those three Swedish/English strings are duplicated in `lib/portal/report-chat.ts` because the
portal has no i18n and cannot import across repos; the coupling is real and named in the file.

**Chat notifications stay in the portal rather than moving to the database, for now.** Widening
`20261112190000` to the other three kinds and deleting the app's client copies is the right end
state and that migration's own argument applies to a second client. It does not work yet: the
member-thread move was safe because the old bundle sent *nothing* for those kinds, so the trigger
could only add. The other three the old bundle **does** send, so a trigger plus client removal
would double every message for anyone still on the previous OTA. The staged version — trigger,
dedupe guard, client removal a release later — is its own change. The full argument is in the header
of `lib/portal/chat-notify.ts`.

**A failed notification never fails the action.** The anslag is published, the decision is written,
the message is sent — by then, reporting an error would be a lie about the part that worked. The
`-utan-avisering` feedback codes say exactly what did not happen and leave the retry to the admin,
who is the only one who can decide to say it another way. The app, by contrast, ignores the result
entirely.

**Publishing an anslag notifies the förening, because the app's does.** The portal wrote the
announcement and stopped there, so an anslag published from the portal reached nobody — same
förening, same table, two outcomes depending on which surface the admin happened to use. The write
is one row in `notificationsv2` with `target_type: 'community_all'` and no recipient; the database
does everything after that, and it is worth knowing that it does rather than reaching for the push
function:

1. `trigger_v2_function_notifications_handle_target_community_all` fans the row out into one
   `individual` row per profile in the förening, excluding the sender, skipping anyone whose
   `notification_preferences` row for the event has `enabled = false`.
2. `trigger_send_push_notification` fires on each of those and POSTs to `send-push-notifications`.

So there is nothing to invoke. Writing the fan-out in the portal would duplicate a trigger and race
with it.

`lib/portal/notify.ts` has the shape, and every field in it was read off real app-created rows in
production rather than inferred from the app's TypeScript — which caught two things:
`action_data.announcementId` is a **number** (the app's own annotation says `string`, but the value
comes from a bigint column), and `title`/`body` are empty strings rather than null, because the
columns are NOT NULL and the localized copy is rendered at read and push time from `event_type` plus
`action_data`. The Swedish body is ``Admin {{userName}} tillkännagav: "{{announcementPreview}}"``, so
both keys must be present and non-empty or a member gets a push with a raw `{{placeholder}}` in it —
which has happened twice in this product, and is why `tests/notifications/notificationCopy.test.ts`
exists in the app repo.

**Pinning notifies too; unpinning does not.** Straight from the app, which notifies on
`if (!currentPinStatus)`. Creating with "fastnåla" ticked notifies once, not twice — that path never
reaches `setAnnouncementPin`.

**`community_id` is never a form field.** It comes from the session every time. A hidden input would
make the förening an access-control surface; RLS would refuse a foreign id, but not sending one
means there is nothing to refuse. A super admin's `?forening=` picker is the one exception, and it
is read only for a super admin — for a BRF admin the parameter is ignored outright rather than
validated, so a hand-edited URL does not even render an empty page for another förening.

**Column-level grants, not just RLS.** This is the one thing that will bite anyone extending the
portal. `authenticated` has **no table-level UPDATE** on several tables, only a column grant:

| table | `authenticated` may UPDATE |
|---|---|
| `reports` | `status`, `admin_id`, `admin_accepted_at`, `resolved_at` |
| `announcements` | `content`, `headline`, `expiration_date`, `pin` |
| `chats` | `last_message`, `last_message_at`, `last_message_sender_id`, `status`, `updated_at` |
| `messages` | `message`, `metadata` |
| `profiles`, `communities`, `chat_participants` | the whole table |

Writing one column outside the grant fails the **entire** statement with
`permission denied for table reports` — which reads like a policy problem and is not one. The report
actions were written with a harmless-looking `updated_at` in the patch and were refused every single
time until it was removed. `tsc` cannot see this, and neither can a code review that only checks
the policies.

**Opening a chat marks it read, so the chat list uses `prefetch={false}`.** App-router prefetch on
hover would otherwise mark threads read that nobody looked at.

**The chat list is driven from `chat_participants`, not `chats`.** A super admin can *see* every
chat through `chats_select`, which is not the same as being in one. An inbox listing threads nobody
addressed to you would be noise, so staff see the same list as a BRF admin — and a thread you can
read but not post in renders read-only rather than offering a compose box that would be refused.

**Messages load newest-first and are reversed for display.** Ascending with a `limit` fetches the
*oldest* 400, which on a long thread shows the beginning of a conversation and hides the reply the
admin came to read, while still looking like a complete chat.

## Looking like the app

Three passes, and each one was wrong in a way worth writing down.

The first matched the app's **colours** and then looked nothing like it, because colour was never
the difference. The second fixed the shapes but kept the app's **fonts**, which on the web is the
dullest pairing available. The third is the one described here.

### Typography is grannsam.nu's, not the app's

The app declares `Inria Serif` and `Roboto` in `src/styles/palette.ts`. Those are a React Native
bundle's constraints — Roboto is Android's system face — not a brand decision, and copying them onto
the web produced exactly the reaction you would expect: *fonts very dull*.

The brand's **web** voice already exists in this repo. `public/assets/css/output.css` sets
**Bricolage Grotesque** for every heading on grannsam.nu and **Manrope** for its body text. The
portal is a web surface, so it speaks in that voice: display carries headings, the stat numbers and
the brand mark; Manrope carries everything that has to be read at 13–15px, which a display face
never does well. Two faces, no more.

### Shapes are the app's, and that is where coherence actually comes from

`features/inbox/components/ChatListCard.tsx` in the app repo sets out the rule at length and it is
the single most useful thing to copy: **one visual per row, 40px, round.** An avatar when the row
*is* a person; a tinted circle with an icon when the row is a kind of thing. Not two marks, not a
rounded square, not an icon on a row whose whole page is already that one kind of thing.

- **One card per row** (`.tile` inside `.stack`), floating on the `#FDFBF7` page with the app's
  exact elevation (`shadowOffset {0,2}`, `shadowOpacity 0.1`, `shadowRadius 3` → `--lift`), never a
  bordered table. A bordered table is a spreadsheet and reads as one.
- **A 44px round `.lead`**, which is the app's 40px visual at desktop scale. It was a 12px rounded
  square, and nothing in the app is one.
- **Faces wherever there is a person.** The app's feed leads every post with the author's avatar
  (`PostCard.tsx`), so the portal does the same: the **author** on an anslag row, the **reporter**
  on an ärende row (with the owning admin's small face in the right rail, as on the app's own report
  card), the **counterpart** on a chat row, the member on a member row, and the subject's face in
  every detail page header. A clipboard icon on every row of a page called Ärenden said nothing.
- **The app's admin ring.** `components/ui/Avatar.tsx` draws a `#FF9800` ring (`ADMIN_BADGE`) around
  an admin's avatar. The portal draws the same ring, so a face already answers "is this someone from
  the board" without a column saying so.
- **Section headings are a hairline, not a block.** Icon, name, count, and a rule running out to the
  right (`Section.tsx`). Four 28px tinted icon tiles per page made a list of things feel like a
  form, and four paragraphs of explanatory prose under them was most of what "very text heavy"
  meant. `hint` still exists and is used where an action has consequences — a ban, a role change —
  not above a list whose heading already says what it holds.
- **Badges are sentence case at 12px.** They were 11.5px upper-case with letter-spacing, which reads
  as an enterprise dashboard. Nothing in the app shouts in capitals.
- **Avatars need signing.** `profiles.avatar_url` holds full **public**-object URLs
  (`…/object/public/avatars/…`) while the `avatars` bucket is private — fetching one directly
  returns HTTP 400, measured 2026-12-04. That is not a bug: the app's `signedImageCache.ts` extracts
  the object path from whatever shape the stored value has and signs it, precisely so the buckets
  could go private without a data migration. `lib/portal/storage.ts` is the same extraction, one
  batched `createSignedUrls` per page, with initials in a tinted circle as the fallback.
- **An icon vocabulary, not a set of decorations.** `Icon.tsx` mirrors the names the app uses
  through `@expo/vector-icons` so the two surfaces label the same thing with the same symbol. The
  glyphs are drawn from primitives rather than copied Material path data: a mis-transcribed bezier
  renders as a smear nobody catches in review, and these are verifiable by reading. One
  `currentColor` stroke means an icon always matches the text beside it, including inside a green
  nav row or a red button.
- **Pill buttons**, because the app's are, and a 999px radius next to a 14px card is the app's own
  contrast. A row action with no room for a label is a round `.btn.icon` with the label in `title`.
- **Forms stay shut until asked for.** "Skriv ett nytt anslag" and "Lägg upp en ny förening" are
  `<details>` disclosures. An admin comes to these pages to read far more often than to write, and a
  page that opens with an empty textarea reads as a form with a list attached rather than a notice
  board you can add to.

### Work, not just numbers

Two changes that are UX rather than styling, and matter more than either:

- **The dashboard opens with what is waiting, carrying the faces of the people it is waiting on** —
  `.band`, in the app's cream, with an overlapping `AvatarStack` of the members awaiting a decision
  and one button. It renders *only* when something is actually waiting: a permanent "allt är klart"
  banner is furniture, an admin learns to stop seeing it, and then stops seeing it on the day it
  says something else.
- **A decision is taken where it is read.** Approve and reject are buttons on the pending member's
  own row. `medlemmar/actions.ts` grew one form field for this, `retur=lista`: a decision taken from
  the list returns to the list, anything else returns to the member. An admin with eleven new
  neighbours should not open and come back eleven times.

### Greys, and why there are three of them

`COLORS.gray2` (`#8a8d9f`) is the app's secondary grey and it is **3.29:1 on white** — it fails
WCAG AA for small text. Dates and metadata in the first version used it, and were reported as hard
to read, correctly. The app's palette already carries darker greys, so:

| token | value | contrast on white | use |
|---|---|---|---|
| `--muted` | `#5c5c5c` (`palette.dark_grey`) | 6.69:1 | secondary text anywhere, including the cream page and chat bubbles |
| `--muted-2` | `#757575` (`palette.text_secondary`) | 4.61:1 | tertiary text, **white surfaces only** — 4.46:1 on the cream page and 3.95:1 on a chat bubble, both failing |
| `--icon-faint` | `#a8aab5` | n/a | decorative icons only, never text, where contrast minimums do not apply |

The rule worth keeping: a grey that passes on a card does not necessarily pass on the page. The page
is `#FDFBF7`, not white, and that costs about 0.15:1 — enough to push `#757575` under the line. The
same arithmetic caught `#757575` on `--wash` (`#f6f6f6`) at 4.26:1, which is why the "Snart" pill
uses `--muted`. Derived inks were measured too, not guessed: `--amber-ink` `#7a5600` is 6.18:1 on
`--amber-bg`, `--danger-ink` `#a3241b` is 6.50:1 on `--danger-bg`, and the band's body text is
6.70:1 on cream.

### What makes a list scannable

Three things, and the absence of all three is what made the first version monotonous:

1. **Every row has a leading visual** — a face for a person, a tinted circle for anything else. A
   row of pure text at a uniform height is the same shape as every other row.
2. **The title carries weight.** 17px/500 against 14.5px body and 13px metadata, bold only when
   something is unread — which is the app's own rule, half a step up because a desktop row is wider.
3. **An edge accent only when a row is not ordinary** — a 3px rounded tick, amber for an unclaimed
   ärende or a member awaiting a decision, red for a banned member, green for a pinned anslag or an
   unread chat. Scanning eighty members for the two that need a decision should not require reading
   any of them, and accenting everything would be the same as accenting nothing.

Two smaller ones: the right rail puts the time above a mark (the app's `ChatListCard` rightColumn),
and an ärende with a photograph shows the photograph at 54px — a flooded garage and a dead bulb are
not the same row, and no amount of text makes them look different.

### Role chips

Superadmin and förening admin rendered as the *same* chip — same green, same shield — in the one
list where telling them apart is the point. Now: **solid green for staff**, the rarest and most
powerful thing on the page; **outlined green, labelled "Styrelse", for a förening admin**; and
nothing at all for a plain member, because a chip on every row is the same as no chips. They live
in `Chips.tsx` and are rendered from there in both the list and the detail page, so they cannot
drift apart again. On dev that renders as 2 solid, 4 outlined and 3 bare rows out of 8 — three
distinguishable states, which is the whole point.

## Verified against dev

Neither `tsc` nor `next build` can check a PostgREST select string or a column grant, so both were
checked for real against the dev backend on 2026-12-04, as the signed-in admin, using the same
HS256 token-minting the app's `tests/rls` suite uses:

- **All 17 selects** the portal issues parse and return rows under RLS — including every embedded
  relation (`author:created_by (full_name)`, `banned_by:admin_banned_by (full_name)`, and so on),
  which is exactly the class of thing that is only a string until the server reads it.
- **Every write path**, reversibly: announcement insert → pin (clearing the förening's existing pin,
  then restoring it) → update → delete; the guard trigger refusing `is_admin` on one's own profile
  with 42501, which is what the "egen-profil" message reports; a report taken and restored
  field-for-field; and a message sent in a chat created for the purpose with nobody else in it,
  then deleted — because `notify_member_thread_message` would otherwise push to a teammate's real
  phone. Afterwards: no leftovers, and no förening with two pinned announcements.

- **Every page rendered for real**, not merely compiled. Signed out, the pages redirect before
  rendering, so a 307 proves the gate and nothing else — a broken JSX tree would never show. The
  same minted token was wrapped in the session cookie `@supabase/ssr` writes (`base64-` +
  base64url JSON under `sb-<ref>-auth-token`) and every page fetched, list and detail: all 200, with
  the read-only chat branch rendering for a non-participant and the "egen-profil" notice replacing
  the action buttons on one's own member page. After the redesign the same check counts what
  actually rendered rather than only the status code — faces, admin rings, both role-chip variants,
  thumbnails, the waiting band. Count markers from the **attribute** form (`class="badge solid"`),
  not a bare `badge solid`: the latter also matches the serialised RSC payload further down the
  document and inflates every number.
- **The one query a rendered page could not reach.** The dev test profile is in no chats, so
  `/chattar` rendered its empty state and the participant join never ran. Both of the chat list's
  queries were then run directly against PostgREST as a user who does have chats: 2 chats, 3
  participant rows, the profile embed resolving on all three, and one chat reducing to exactly one
  counterpart — the case that renders a face instead of a tinted mark. Read-only; nothing was
  written and no notification could fire.

- **Every notification the portal now sends**, on 2026-12-08, each one driven through the portal's
  own form as a signed-in admin with no JavaScript, and each one compared field by field against
  rows the app itself had written. Safety first every time: BRF Abc's three profiles hold **zero**
  `push_tokens`, re-checked before each run, and the scripts refuse to run if any appears — Brf
  Ursvik's 5 real devices were never touched. What it caught and what it confirmed:

  - approving a member writes `user_approval` + `user_approved_self`, 14/14 fields matching, and
    the board's row fans out to **nobody**, which is correct rather than broken: `user_approval` is
    seeded `enabled = false` for every profile.
  - taking then resolving an ärende produces the two canned Swedish messages **byte-identical to
    what the app has already written into dev's own support chats** — the check that matters, since
    those strings are duplicated across repos — plus two notifications, 16/16 fields matching.
  - one message per chat kind: the member-filed ärende tells the member; the **admin-filed,
    unassigned** ärende correctly tells nobody; the board's room reaches the other admin with the
    sender excluded; an activity produces the owner row and the participants row.
  - `admin_direct` produces exactly **one** row, carrying the trigger's own fingerprint (icon
    `chat`, `thread_kind`, `member_id` — fields the portal never writes). No duplicate. Adding a
    second writer beside an existing one is how you get double pushes, so this was checked rather
    than reasoned about.

The scripts are not in the repo. They mint a user token from `SUPABASE_JWT_SECRET`, which is a
test-only capability and does not belong next to production code; `tests/rls/clients.ts` in the app
repo is the pattern to copy if this needs doing again.

## Open questions

- **A BankID test environment.** There is one Criipto tenant, on production BankID, shared by dev
  and prod — so building the portal means authenticating with a real personnummer every time, and
  every teammate who tests needs their own dev profile linked. Worth asking Idura for a sandbox
  tenant with BankID test users. (Answered, and no longer open: one application does serve both
  native and web, so `bankid-login` keeps its single audience and the app repo needs no change.)
- **Preview deployments.** Every Vercel preview gets a new hostname and Criipto matches callbacks
  exactly, so previews cannot sign in. Either Idura supports a wildcard callback, or we register one
  fixed staging hostname and point previews at it. Unasked so far.
- **Commercial.** Whether browser authentications fall under the same agreement and volume terms as
  the app, or are counted separately. Unasked.
- **Session length.** Supabase defaults are in force; BankID is re-done on every sign-in
  (`prompt=login`). Whether an admin session should be shorter than a member's is undecided.
- **Swedish only.** The app is sv/en. The portal is sv, with no i18n scaffolding yet — cheap to add
  before there is copy to migrate, expensive after. One piece of copy already has to exist in both
  languages regardless: the ärende decision messages go to a resident and are rendered in *their*
  `preferred_language`, so `lib/portal/report-chat.ts` carries a hand-copied sv/en table. That is
  the first thing i18n scaffolding should absorb.
- **Consolidating chat notifications into the database.** The right end state is one definition of
  what a chat notification says, next to the message, as `20261112190000` already does for the two
  member-thread kinds. Blocked on rollout rather than design: for the other three kinds the app's
  client already sends, so a trigger plus client removal doubles every message for anyone on the
  previous OTA. Needs a trigger, a dedupe guard, and the client removal a release later.
- ~~**`notification_preferences` has `SELECT USING (true)`.**~~ Closed 2026-12-08 by the app repo's
  `20261208200000`, which scoped the policy to own-rows and added `notification_event_enabled()` so
  this portal's one cross-user check keeps working. Measured before the fix as the plain member
  fixture: 242 rows readable, 220 of them other people's, across 2 föreningar; after: 22, their own.
  Still owed: `get_advisors(security)` and `(performance)` have not been run against it, or against
  the `crm_*` DDL — both were authored without the Supabase MCP server connected.
- **Who actually sends the CRM mail.** Today: the admin's own mail client, via `mailto:`, with the
  portal recording it. A real sender would be an edge function on the existing Resend account, which
  brings a secret, a prod deploy, delivery and bounce webhooks (`message_id` and `delivery_status`
  are already in the schema for them) and a decision about what the From address should be. Not
  started.
- **Closing the loop.** `crm_accounts.community_id` links a prospect to a real förening once they
  sign up, and the portal shows the link when it is set — but nothing sets it, and
  `crm_accounts.status` has no "customer" value to move to. The pipeline currently ends at
  *Intresserad*.
- **Where the imports come from.** `crm_accounts.source` records it (`ursvik_xlsx_2026_11_26` for
  the first 36, `portal_manual` for anything added here). Bulk imports stay migrations in the app
  repo; the portal's add form is for one förening you found yourself.
