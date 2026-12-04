import { messageFor } from "@/lib/portal/feedback";
import { Icon } from "./Icon";

/**
 * Renders the banner a Server Action redirected back with. Unknown codes render nothing rather than
 * echoing the query string, so a crafted `?fel=<script>` cannot put attacker text on the page.
 */
export function Alert({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const ok = messageFor(searchParams.ok);
  const bad = messageFor(searchParams.fel);
  if (!ok && !bad) return null;

  return (
    <div className={`alert ${ok ? "ok" : "bad"}`} role="status">
      <Icon name={ok ? "check" : "cross"} size={17} />
      <span>{ok ?? bad}</span>
    </div>
  );
}
