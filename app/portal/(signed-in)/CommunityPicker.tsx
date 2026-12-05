import type { Scope } from "@/lib/portal/scope";

/**
 * A GET form, not an onChange handler: no client component, no JavaScript, and the resulting URL is
 * shareable and reloadable. Submits on change for anyone with JS, and the button is there for
 * anyone without — which also covers the moment before hydration.
 */
export function CommunityPicker({ scope, action }: { scope: Scope; action: string }) {
  if (scope.choices.length <= 1) return null;

  return (
    <form method="get" action={action} className="form" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <label htmlFor="forening" style={{ color: "var(--muted)", fontSize: 14 }}>
        Förening
      </label>
      <select
        id="forening"
        name="forening"
        defaultValue={scope.communityId ?? ""}
        style={{ width: "auto", minWidth: 200 }}
      >
        {scope.choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <button type="submit" className="btn secondary small">
        Visa
      </button>
    </form>
  );
}
