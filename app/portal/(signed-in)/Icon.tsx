import type { ReactNode } from "react";

/**
 * The portal's icon set.
 *
 * The app uses MaterialCommunityIcons through `@expo/vector-icons` — pin, pencil, chevron-right,
 * check-circle, close-circle, account-group, chat, home-city, map-marker, email, shield-account,
 * plus. That vocabulary is mirrored here by name so the two surfaces label the same thing with the
 * same symbol.
 *
 * Drawn from primitives rather than copied Material path data, deliberately: a 24px Material glyph
 * is a few hundred bezier coordinates, and a mis-transcribed one renders as a smear that nobody
 * notices in review. These are geometric, verifiable by reading, and consistent with each other,
 * which matters more than matching Material's exact silhouette. One `currentColor` stroke means an
 * icon always matches the text it sits beside, including inside a green nav row or a red button.
 */
const PATHS: Record<string, ReactNode> = {
  // ── Added for the card and row redesign ────────────────────────────────
  "arrow-right": (
    <>
      <line x1="4" y1="12" x2="19" y2="12" />
      <polyline points="13 6 19 12 13 18" />
    </>
  ),
  inbox: (
    <>
      <path d="M3 13l2.4-8.2A1 1 0 0 1 6.4 4h11.2a1 1 0 0 1 1 .8L21 13" />
      <path d="M3 13h5l1 2.5h6l1-2.5h5v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6Z" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <line x1="3.5" y1="10" x2="20.5" y2="10" />
      <line x1="8" y1="3.5" x2="8" y2="6.5" />
      <line x1="16" y1="3.5" x2="16" y2="6.5" />
    </>
  ),
  flag: (
    <>
      <line x1="6" y1="3.5" x2="6" y2="21" />
      <path d="M6 4.5h11l-2 4 2 4H6" />
    </>
  ),
  // ── Navigation ─────────────────────────────────────────────────────────
  home: (
    <>
      <polyline points="3 11 12 4 21 11" />
      <path d="M5.5 9.8V20h13V9.8" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  megaphone: (
    <>
      <path d="M4 10v4l12 5V5L4 10Z" />
      <path d="M4 10H3a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h1" />
      <path d="M18 9a3 3 0 0 1 0 6" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
      <path d="M16 5.6a3.2 3.2 0 0 1 0 4.8" />
      <path d="M17 14.6a5.5 5.5 0 0 1 3.5 5.4" />
    </>
  ),
  clipboard: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V3h6v1" />
      <line x1="9" y1="10" x2="15" y2="10" />
      <line x1="9" y1="14" x2="13" y2="14" />
    </>
  ),
  chat: (
    <>
      <path d="M4 5h16v10H9l-5 4V5Z" />
      <line x1="8" y1="9" x2="16" y2="9" />
    </>
  ),
  building: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="1.5" />
      <line x1="8" y1="7" x2="10" y2="7" />
      <line x1="14" y1="7" x2="16" y2="7" />
      <line x1="8" y1="11" x2="10" y2="11" />
      <line x1="14" y1="11" x2="16" y2="11" />
      <path d="M10 21v-4h4v4" />
    </>
  ),

  // ── Status and action ──────────────────────────────────────────────────
  pin: (
    <>
      <path d="M9 3h6l-1 6 3 3H7l3-3-1-6Z" />
      <line x1="12" y1="12" x2="12" y2="21" />
    </>
  ),
  "pin-off": (
    <>
      <path d="M9 3h6l-1 6 3 3H7l3-3-1-6Z" />
      <line x1="12" y1="12" x2="12" y2="21" />
      <line x1="4" y1="4" x2="20" y2="20" />
    </>
  ),
  pencil: (
    <>
      <path d="M16.5 3.8l3.7 3.7L8.7 19H5v-3.7L16.5 3.8Z" />
      <line x1="14.6" y1="5.7" x2="18.3" y2="9.4" />
    </>
  ),
  check: (
    <>
      <circle cx="12" cy="12" r="9" />
      <polyline points="8 12.5 11 15.5 16.5 9.5" />
    </>
  ),
  cross: (
    <>
      <circle cx="12" cy="12" r="9" />
      <line x1="9" y1="9" x2="15" y2="15" />
      <line x1="15" y1="9" x2="9" y2="15" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15.5 14" />
    </>
  ),
  ban: (
    <>
      <circle cx="12" cy="12" r="9" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 2.5v5.8c0 4.3-2.9 7.6-7 9.2-4.1-1.6-7-4.9-7-9.2V5.5L12 3Z" />
      <polyline points="9 12 11.3 14.3 15.4 10" />
    </>
  ),
  plus: (
    <>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </>
  ),
  trash: (
    <>
      <polyline points="4 7 20 7" />
      <path d="M9 7V4.5h6V7" />
      <path d="M6 7l1 13h10l1-13" />
      <line x1="11" y1="11" x2="11" y2="16" />
      <line x1="13" y1="11" x2="13" y2="16" />
    </>
  ),
  send: (
    <>
      <path d="M4 12l16-7-7 16-2.5-6.5L4 12Z" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <polyline points="4 7 12 13 20 7" />
    </>
  ),
  "map-pin": (
    <>
      <path d="M12 21s6-5.4 6-10a6 6 0 1 0-12 0c0 4.6 6 10 6 10Z" />
      <circle cx="12" cy="11" r="2.2" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="8.5" cy="10" r="1.6" />
      <polyline points="5 17 10 12.5 13.5 15.5 16 13.5 19 16.5" />
    </>
  ),
  chevron: (
    <>
      <polyline points="9 6 15 12 9 18" />
    </>
  ),
  back: (
    <>
      <polyline points="14 6 8 12 14 18" />
    </>
  ),
  logout: (
    <>
      <path d="M14 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8" />
      <polyline points="15 8 19 12 15 16" />
      <line x1="10" y1="12" x2="19" y2="12" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.6-5.9" />
      <polyline points="20 4 20 9 15 9" />
    </>
  ),
};

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName | string;
  size?: number;
  className?: string;
}) {
  const children = PATHS[name];
  if (!children) return null;

  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={{ flex: "0 0 auto" }}
    >
      {children}
    </svg>
  );
}

/**
 * A face, in the app's shape.
 *
 * `components/ui/Avatar.tsx` in the app draws a round image and, for an admin, a ring in #FF9800
 * about 15% larger than the image with a small badge on it. The ring is carried over here because
 * it is the app's admin mark: an admin who has used the phone already reads an orange ring as
 * "someone from the board", so a list of faces needs no extra column to say so.
 *
 * `src` is a short-lived signed URL (see lib/portal/storage.ts); when there is none, initials in a
 * tinted circle, which is what the app falls back to as well.
 */
export function Avatar({
  name,
  src,
  size = 44,
  admin = false,
}: {
  name: string | null;
  src?: string | null;
  size?: number;
  admin?: boolean;
}) {
  const letters = (() => {
    if (!name) return "?";
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  })();

  return (
    <span className={`ava${admin ? " is-admin" : ""}`} style={{ width: size, height: size }}>
      {src ? (
        /* eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase URL;
           next/image would need a per-project remote host allow-list. */
        <img className="img" src={src} alt="" width={size} height={size} style={{ width: size, height: size }} />
      ) : (
        <span className="initials" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
          {letters}
        </span>
      )}
    </span>
  );
}

export interface Face {
  name: string | null;
  src?: string | null;
  admin?: boolean;
}

/**
 * Overlapping faces, for "who is waiting" and "who is in this conversation". People are easier to
 * recognise than a count is to read, and a count of three tells an admin nothing about whether
 * they already know the three.
 */
export function AvatarStack({
  faces,
  size = 34,
  max = 5,
  on = "cream",
}: {
  faces: Face[];
  size?: number;
  max?: number;
  /** Which surface the stack sits on — the ring between faces is drawn in that colour. */
  on?: "cream" | "surface";
}) {
  if (faces.length === 0) return null;
  const shown = faces.slice(0, max);
  const rest = faces.length - shown.length;

  return (
    <span className={`ava-stack${on === "cream" ? " on-cream" : ""}`}>
      {shown.map((face, index) => (
        <Avatar key={index} name={face.name} src={face.src} size={size} admin={face.admin} />
      ))}
      {rest > 0 && (
        <span className="more" style={{ width: size, height: size }}>
          +{rest}
        </span>
      )}
    </span>
  );
}
