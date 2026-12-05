import type { ReactNode } from "react";
import { Icon } from "./Icon";

/**
 * A section heading: icon, name, count, and a hairline running out to the right edge.
 *
 * Every list page used to build this by hand, which is how four pages ended up with four slightly
 * different headings, each carrying a 28px tinted icon tile and a sentence of explanatory prose
 * underneath. Four heavy blocks and four paragraphs per page is most of what "very text heavy"
 * was describing.
 *
 * `hint` is deliberately optional and used sparingly — on pages where an action has consequences
 * (a ban, a role change), not above a list whose heading already says what it holds.
 */
export function Section({
  icon,
  title,
  count,
  hint,
  children,
}: {
  icon: string;
  title: string;
  count?: number;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="section">
      <h2>
        <Icon name={icon} size={18} />
        {title}
        {count !== undefined && count > 0 && <span className="n">{count}</span>}
        <span className="rule" aria-hidden="true" />
      </h2>
      {hint && <p className="hint">{hint}</p>}
      {children}
    </section>
  );
}

/** An empty list, with the section's own symbol instead of a bare sentence. */
export function Empty({ icon, children }: { icon?: string; children: ReactNode }) {
  return (
    <div className="empty">
      {icon && <Icon name={icon} size={26} />}
      {children}
    </div>
  );
}
