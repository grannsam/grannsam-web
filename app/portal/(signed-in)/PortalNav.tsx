"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  /** Built yet? Items that are not render as a dimmed row with a "Snart" badge. */
  ready: boolean;
}

/**
 * Unbuilt items are deliberately not links. A nav that promises a page and delivers a 404 is worse
 * than one that says "Snart" — and stub pages would have to be written, reviewed and then deleted.
 */
export function PortalNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();

  return (
    <nav className="portal-nav" aria-label="Huvudmeny">
      {items.map((item) =>
        item.ready ? (
          <Link
            key={item.href}
            href={item.href}
            aria-current={pathname === item.href ? "page" : undefined}
          >
            {item.label}
          </Link>
        ) : (
          <a key={item.href} aria-disabled="true" style={{ color: "var(--ink-soft)", cursor: "default" }}>
            {item.label}
            <span className="soon">Snart</span>
          </a>
        ),
      )}
    </nav>
  );
}
