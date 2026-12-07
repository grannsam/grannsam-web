/**
 * Which database is this portal pointed at, and should anyone be told?
 *
 * Two environment variables are the ENTIRE difference between a dev portal and a production one —
 * same code, same Criipto application, same BankID. A production deploy carrying dev's Supabase URL
 * would sign staff in happily and show them the wrong förening's members, with nothing on screen to
 * say so.
 *
 * The first version of this printed the project ref in the sidebar for every superadmin and left the
 * verdict to the reader. That was wrong about who the readers are. `is_super_admin` is not
 * "engineer" — it is Grannsam staff, most of whom do outreach and support, and a 20-character
 * identifier in grey monospace told them nothing they could act on while being on screen all day.
 * Meanwhile the one person who could act on it only ever looks at deploy time.
 *
 * So the signal is inverted: say nothing when the answer is right, and say it loudly when it is not.
 *
 * `PORTAL_EXPECTED_SUPABASE_REF` carries the expectation, and only production sets it. Still no
 * project ref in this repo — the expectation is configuration, like the URL it is checked against,
 * and it lives in the same place. Being a server-only variable it is also read per request rather
 * than inlined at build time, so correcting a mistyped one does not need a rebuild.
 *
 * Deliberately: an unset expectation means "assume this is not production". A new environment gets
 * the amber chip until someone says otherwise, which fails in the safe direction — the alternative
 * (silence by default) would hide exactly the misconfiguration this exists to catch.
 */

export type BackendNotice = {
  /** `test` — not production, as far as we have been told. `wrong` — claims to be, and is not. */
  tone: "test" | "wrong";
  label: string;
  /** The ref actually in use, or null when the URL is missing or not a Supabase one. */
  ref: string | null;
  /** Long form, for `title`. The chip itself stays short enough to fit the sidebar. */
  detail: string;
};

/** `https://abcdef.supabase.co` → `abcdef`. Null rather than a guess if it is not that shape. */
export function refFromUrl(url: string | undefined | null): string | null {
  return url?.match(/^https?:\/\/([a-z0-9-]+)\.supabase\./i)?.[1] ?? null;
}

/**
 * Pure so it can be reasoned about and tested without touching `process.env`.
 *
 * @param url      the `NEXT_PUBLIC_SUPABASE_URL` actually in use
 * @param expected the ref this deployment is supposed to be using, or null/empty if unstated
 */
export function backendNotice(
  url: string | undefined | null,
  expected: string | undefined | null,
): BackendNotice | null {
  const ref = refFromUrl(url);
  const want = expected?.trim() || null;

  if (!want) {
    return {
      tone: "test",
      label: "Testmiljö",
      ref,
      detail: ref
        ? `Databas ${ref}. Inte produktion — uppgifterna här är testdata.`
        : "Ingen Supabase-databas är konfigurerad.",
    };
  }

  // Case-insensitively: a DNS host is case-insensitive, so a URL pasted with an uppercase host
  // reaches the same database. Screaming "wrong database" at a portal that is in fact correct would
  // teach everyone to ignore the chip, which costs more than the typo.
  if (ref?.toLowerCase() === want.toLowerCase()) return null;

  return {
    tone: "wrong",
    label: "Fel databas",
    ref,
    detail: ref
      ? `Den här portalen ska använda ${want} men använder ${ref}. Logga ut och hör av dig till utvecklarna innan du ändrar något.`
      : `Den här portalen ska använda ${want} men ingen giltig databas är konfigurerad.`,
  };
}
