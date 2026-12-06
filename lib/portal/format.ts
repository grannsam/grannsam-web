/**
 * Swedish formatting, server-side and deterministic.
 *
 * `toLocaleString` without an explicit time zone renders in the *server's* zone, which on Vercel is
 * UTC — so an announcement posted at 00:30 Stockholm time would show as the previous day. Every
 * formatter here pins `Europe/Stockholm`, which is the only time zone this product has users in.
 */
const DATE = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm",
  year: "numeric",
  month: "short",
  day: "numeric",
});

const DATE_TIME = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const TIME = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm",
  hour: "2-digit",
  minute: "2-digit",
});

function parse(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: string | null | undefined): string {
  const date = parse(value);
  return date ? DATE.format(date) : "—";
}

export function formatDateTime(value: string | null | undefined): string {
  const date = parse(value);
  return date ? DATE_TIME.format(date) : "—";
}

/** Today → "14:32"; anything older → "12 mars". Used in list rows, where space is tight. */
export function formatWhen(value: string | null | undefined): string {
  const date = parse(value);
  if (!date) return "—";
  const today = DATE.format(new Date());
  return DATE.format(date) === today ? TIME.format(date) : DATE.format(date);
}

/** True when an announcement's expiry has passed. Null expiry never expires. */
export function hasExpired(expiration: string | null | undefined): boolean {
  const date = parse(expiration);
  return date ? date.getTime() < Date.now() : false;
}

/** First line, truncated — for list subtitles. Never trusts the input to be short. */
export function preview(text: string | null | undefined, max = 120): string {
  if (!text) return "";
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export function initials(fullName: string | null | undefined): string {
  if (!fullName) return "?";
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
