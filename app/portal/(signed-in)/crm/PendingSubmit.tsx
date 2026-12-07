"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Icon } from "../Icon";

/**
 * The send itself stays a server action and reports with a redirect banner. This island only
 * exists so the button can say the request is in flight — a CRM send waits on Resend, and a
 * silent button reads as "nothing happened".
 */
export function PendingSubmit({
  children,
  pendingLabel,
  className = "btn",
  icon,
}: {
  children: ReactNode;
  pendingLabel: string;
  className?: string;
  icon?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending}>
      {icon ? <Icon name={icon} size={17} /> : null}
      {pending ? pendingLabel : children}
    </button>
  );
}
