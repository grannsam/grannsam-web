/**
 * How a Server Action reports back.
 *
 * Deliberately a redirect carrying a query parameter rather than `useActionState`: that would make
 * every page with a form a Client Component, ship React state to the browser for a result the
 * server already knows, and break entirely without JavaScript. A redirect works in every case,
 * leaves a URL you can reload safely (the POST is not re-submitted), and keeps these pages Server
 * Components with no client bundle at all.
 *
 * The message text lives here, keyed by a short code, so what the browser sees is
 * `?fel=ej-behorig` and never a database error. Policy denials and constraint violations must not
 * be distinguishable from the outside — the detail goes to the server log.
 */
import { redirect } from "next/navigation";

export const MESSAGES: Record<string, string> = {
  // Successes
  "anslag-skapat": "Anslaget publicerades.",
  "anslag-uppdaterat": "Anslaget uppdaterades.",
  "anslag-borttaget": "Anslaget togs bort.",
  "anslag-fastnalat": "Anslaget är nu fastnålat.",
  // Published, but the förening was not told. A success, because the anslag is live — with the one
  // thing that did not happen named, since the admin is the only one who can decide to retry.
  "anslag-skapat-utan-avisering":
    "Anslaget publicerades, men aviseringen till medlemmarna gick inte ut.",
  "anslag-fastnalat-utan-avisering":
    "Anslaget är nu fastnålat, men aviseringen till medlemmarna gick inte ut.",
  "anslag-losnalat": "Anslaget är inte längre fastnålat.",
  "medlem-godkand": "Medlemmen godkändes.",
  // Decided, but nobody was told. A success, because the decision is written and is not safely
  // repeatable — with the one thing that did not happen named, since the admin is the only one who
  // can decide whether to say it another way. Same pattern as the anslag codes above.
  "medlem-godkand-utan-avisering":
    "Medlemmen godkändes, men aviseringen till medlemmen och styrelsen gick inte ut.",
  "medlem-nekad": "Medlemmen nekades.",
  "medlem-nekad-utan-avisering":
    "Medlemmen nekades, men aviseringen till styrelsen gick inte ut.",
  "medlem-aterstalld": "Medlemmens status återställdes.",
  "medlem-admin": "Medlemmen är nu administratör.",
  "medlem-ej-admin": "Medlemmen är inte längre administratör.",
  "medlem-avstangd": "Medlemmen stängdes av.",
  "medlem-avstangd-utan-avisering":
    "Medlemmen stängdes av, men aviseringen till styrelsen gick inte ut.",
  "medlem-aterupptagen": "Avstängningen togs bort.",
  "arende-overtaget": "Du har tagit ärendet.",
  "arende-lost": "Ärendet markerades som löst.",
  "arende-avskrivet": "Ärendet avskrevs.",
  // The status is written; the filer was not told. Named, because only the admin can decide to say
  // it another way — in the ärendets chatt, by hand.
  "arende-overtaget-utan-avisering":
    "Du har tagit ärendet, men meddelandet till den som anmälde gick inte ut.",
  "arende-lost-utan-avisering":
    "Ärendet markerades som löst, men meddelandet till den som anmälde gick inte ut.",
  "arende-avskrivet-utan-avisering":
    "Ärendet avskrevs, men meddelandet till den som anmälde gick inte ut.",
  "arende-aterupptaget": "Ärendet öppnades igen.",
  "meddelande-skickat": "Meddelandet skickades.",
  // Sent, but nobody was told it arrived. Two of the five chat kinds notify from the database and
  // cannot land here; the other three are written by the portal. See lib/portal/chat-notify.ts.
  "meddelande-skickat-utan-avisering":
    "Meddelandet skickades, men aviseringen till mottagaren gick inte ut.",
  "forening-skapad": "Föreningen skapades.",
  "forening-uppdaterad": "Föreningen uppdaterades.",
  "crm-utskick-skickat": "Utskicket skickades till föreningens adress och CRM uppdaterades. Det hamnar inte i din egen inkorg.",
  "crm-utskick-delvis": "En del utskick gick iväg till föreningarnas adresser och CRM uppdaterades, men några mottagare hoppades över eller misslyckades.",

  // CRM (superadmin only)
  "crm-konto-skapat": "Föreningen lades till i CRM.",
  "crm-konto-uppdaterat": "Uppgifterna sparades.",
  "crm-anteckning-sparad": "Anteckningen sparades.",
  "crm-status-andrad": "Statusen ändrades.",
  "crm-status-oforandrad": "Statusen var redan den.",
  "crm-ej-utskick": "Föreningen är nu undantagen från utskick.",
  "crm-utskick-tillatet": "Undantaget togs bort — utskick är tillåtna igen.",
  "crm-kontakt-tillagd": "Kontakten lades till.",
  "crm-primar-kontakt": "Kontakten är nu den primära.",
  "crm-kontakt-aktiv": "Adressen är aktiv igen.",
  "crm-kontakt-sparrad": "Adressen används inte längre för utskick.",
  "crm-kontakt-borttagen": "Kontakten togs bort.",
  "crm-utskick-registrerat": "Utskicket registrerades.",
  "crm-svar-registrerat": "Svaret registrerades.",
  "crm-mall-skapad": "Mallen skapades.",
  "crm-mall-sparad": "Mallen sparades.",

  // Failures
  "ej-behorig": "Du har inte behörighet till den åtgärden.",
  "saknas": "Posten finns inte, eller är inte din att ändra.",
  "ogiltig": "Något i formuläret saknas eller är felaktigt.",
  "egen-profil": "Du kan inte ändra behörighet eller avstängning på din egen profil.",
  "tomt-meddelande": "Skriv något innan du skickar.",
  "redan-taget": "Någon annan hann före — ladda om sidan.",
  "crm-mail-ej-konfigurerad": "CRM-utskick kan inte skicka än. Lägg in e-postinställningarna för CRM först.",
  "crm-avsandare-ej-verifierad": "Resend avvisade avsändaren. CRM skickar från info@grannsam.nu, och den domänen måste vara verifierad. Inget mejl lämnade.",
  "crm-utskick-misslyckades": "Inga utskick kunde skickas. Inget mejl lämnade, och CRM ändrades inte.",
  "ogiltig-epost": "Det där ser inte ut som en e-postadress.",
  "orgnr-finns": "Det organisationsnumret finns redan i CRM.",
  "epost-finns": "Adressen finns redan på den föreningen.",
  "slug-finns": "Det namnet (slug) är redan taget.",
  "skal-saknas": "Skriv varför föreningen undantas från utskick.",
  "utskick-sparrat": "Föreningen är spärrad för utskick — inget registrerades.",
  "kontakt-ej-sparad": "Föreningen skapades, men e-postadressen sparades inte. Lägg till den här.",
  "fel": "Det gick inte. Försök igen, och hör av dig om det upprepas.",
};

export function messageFor(code: string | string[] | undefined): string | null {
  if (typeof code !== "string") return null;
  return MESSAGES[code] ?? null;
}

/**
 * Attach `ok` or `fel` without clobbering a path that already has a query, such as
 * `/crm?vy=att-kontakta`. A second `?` is not a query parameter, so the banner never rendered.
 */
function redirectWith(path: string, key: "ok" | "fel", code: string): never {
  const url = new URL(path, "http://localhost");
  url.searchParams.set(key, code);
  redirect(`${url.pathname}${url.search}`);
}

/** Leaves the action with a success banner on `path`. */
export function succeed(path: string, code: keyof typeof MESSAGES | string): never {
  redirectWith(path, "ok", code);
}

/** Leaves the action with an error banner on `path`. Logs `detail` server-side only. */
export function failWith(
  path: string,
  code: keyof typeof MESSAGES | string,
  detail?: unknown,
): never {
  if (detail !== undefined) console.error(`[portal] ${code}:`, detail);
  redirectWith(path, "fel", code);
}
