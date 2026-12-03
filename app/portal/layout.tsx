import type { Metadata } from "next";
import { Bricolage_Grotesque } from "next/font/google";
import "./portal.css";

const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  display: "swap",
  weight: ["400", "600", "700"],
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
    <div className={`portal-root ${bricolage.className}`}>
      {children}
    </div>
  );
}
