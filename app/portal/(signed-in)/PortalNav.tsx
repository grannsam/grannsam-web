"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  /** Built yet? Items that are not render as a dimmed row with a "Snart" badge. */
  ready: boolean;
  /** Things waiting for someone. Zero and undefined both render nothing. */
  count?: number;
}

export function PortalNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();

  return (
    <nav className="portal-nav" aria-label="Huvudmeny">
      {items.map((item) => {
        // A section is current for its own page and everything under it, so /medlemmar/<id> keeps
        // Medlemmar highlighted. "/" would otherwise match every path.
        const current =
          item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);

        if (!item.ready) {
          return (
            <a key={item.href} aria-disabled="true" style={{ color: "var(--muted)", cursor: "default" }}>
              {item.label}
              <span className="soon">Snart</span>
            </a>
          );
        }

        return (
          <Link key={item.href} href={item.href} aria-current={current ? "page" : undefined}>
            {item.label}
            {item.count && item.count > 0 ? (
              <span className="count" aria-label={`${item.count} väntar`}>
                {item.count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
