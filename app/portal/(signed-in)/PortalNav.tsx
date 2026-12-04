"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icon";

export interface NavItem {
  href: string;
  label: string;
  /** Built yet? Items that are not render as a dimmed row with a "Snart" badge. */
  ready: boolean;
  /** Name from the Icon set. The app labels these same sections with the same symbols. */
  icon?: string;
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
              {item.icon && <Icon name={item.icon} />}
              <span className="label">{item.label}</span>
              <span className="soon">Snart</span>
            </a>
          );
        }

        return (
          <Link key={item.href} href={item.href} aria-current={current ? "page" : undefined}>
            {item.icon && <Icon name={item.icon} />}
            <span className="label">{item.label}</span>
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
