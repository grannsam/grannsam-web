import type { Metadata } from "next";
import { Bricolage_Grotesque, Manrope } from "next/font/google";
import "./portal.css";

/**
 * Typography is **grannsam.nu's**, not the app's.
 *
 * This was the other way round and it was wrong. The app declares `Inria Serif` and `Roboto` in
 * `src/styles/palette.ts` because those are what a React Native bundle can rely on — Roboto is
 * Android's system face. Copying them onto the web gave the portal the single dullest pairing
 * available, and dull was exactly the complaint.
 *
 * The brand's *web* voice already exists and is distinctive: `public/assets/css/output.css` in this
 * repo sets Bricolage Grotesque for every heading on grannsam.nu and Manrope for its body text. The
 * portal is a web surface, so it speaks in that voice — an admin who has seen the marketing site or
 * the signup flow arrives somewhere that looks like the same company.
 *
 * Two faces, no more. Display carries headings, numbers and the brand; Manrope carries everything
 * that has to be read at 13–15px, which a display face never does well.
 */
const display = Bricolage_Grotesque({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-display",
});

const sans = Manrope({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-body",
});

/**
 * `noindex, nofollow` overrides the root layout, which opts the marketing site in. Nothing in the
 * portal should ever appear in a search result, including the login page — it names the product's
 * admin surface and invites a crawler to probe it.
 */
export const metadata: Metadata = {
  title: { default: "Grannsam Admin", template: "%s | Grannsam Admin" },
  robots: { index: false, follow: false, nocache: true },
};

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`portal-root ${display.variable} ${sans.variable}`}>
      {children}
    </div>
  );
}
