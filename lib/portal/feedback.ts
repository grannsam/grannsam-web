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
  "anslag-losnalat": "Anslaget är inte längre fastnålat.",
  "medlem-godkand": "Medlemmen godkändes.",
  "medlem-nekad": "Medlemmen nekades.",
  "medlem-aterstalld": "Medlemmens status återställdes.",
  "medlem-admin": "Medlemmen är nu administratör.",
  "medlem-ej-admin": "Medlemmen är inte längre administratör.",
  "medlem-avstangd": "Medlemmen stängdes av.",
  "medlem-aterupptagen": "Avstängningen togs bort.",
  "arende-overtaget": "Du har tagit ärendet.",
  "arende-lost": "Ärendet markerades som löst.",
  "arende-avskrivet": "Ärendet avskrevs.",
  "arende-aterupptaget": "Ärendet öppnades igen.",
  "meddelande-skickat": "Meddelandet skickades.",
  "forening-skapad": "Föreningen skapades.",
  "forening-uppdaterad": "Föreningen uppdaterades.",
  "crm-utskick-skickat": "Utskicket skickades och CRM uppdaterades.",
  "crm-utskick-delvis": "En del utskick gick iväg och CRM uppdaterades, men några mottagare hoppades över eller misslyckades.",

  // Failures
  "ej-behorig": "Du har inte behörighet till den åtgärden.",
  "saknas": "Posten finns inte, eller är inte din att ändra.",
  "ogiltig": "Något i formuläret saknas eller är felaktigt.",
  "egen-profil": "Du kan inte ändra behörighet eller avstängning på din egen profil.",
  "tomt-meddelande": "Skriv något innan du skickar.",
  "redan-taget": "Någon annan hann före — ladda om sidan.",
  "crm-mail-ej-konfigurerad": "CRM-utskick kan inte skicka än. Lägg in e-postinställningarna för CRM först.",
  "crm-utskick-misslyckades": "Inga utskick kunde skickas. Kontrollera mall, mottagare och e-postkonfiguration.",
  "fel": "Det gick inte. Försök igen, och hör av dig om det upprepas.",
};

export function messageFor(code: string | string[] | undefined): string | null {
  if (typeof code !== "string") return null;
  return MESSAGES[code] ?? null;
}

/** Leaves the action with a success banner on `path`. */
export function succeed(path: string, code: keyof typeof MESSAGES | string): never {
  redirect(`${path}?ok=${encodeURIComponent(code)}`);
}

/** Leaves the action with an error banner on `path`. Logs `detail` server-side only. */
export function failWith(
  path: string,
  code: keyof typeof MESSAGES | string,
  detail?: unknown,
): never {
  if (detail !== undefined) console.error(`[portal] ${code}:`, detail);
  redirect(`${path}?fel=${encodeURIComponent(code)}`);
}
