import type { Metadata } from "next";
import { Inria_Serif, Roboto } from "next/font/google";
import "./portal.css";

/**
 * Typography follows the APP, not the marketing site. `src/styles/palette.ts` in the app repo sets
 * Inria Serif as both header and body face and Roboto Medium for H1; the app's own text is system
 * sans in practice. So: Inria Serif for headings, where it carries the brand, and Roboto for body
 * and UI, where a serif at 14px in a dense table is simply harder to read.
 *
 * The marketing site's Bricolage Grotesque was here before and is deliberately gone. An admin who
 * switches between the app and this portal all day should feel one product; the public site is a
 * different audience and may look different.
 */
const inria = Inria_Serif({
  subsets: ["latin"],
  display: "swap",
  weight: ["400", "700"],
  variable: "--font-heading",
});

const roboto = Roboto({
  subsets: ["latin"],
  display: "swap",
  weight: ["400", "500", "700"],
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
    <div className={`portal-root ${inria.variable} ${roboto.variable}`}>
      {children}
    </div>
  );
}
