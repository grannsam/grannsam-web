import { Icon } from "./Icon";

/**
 * Role and state chips, in one place.
 *
 * They were duplicated between the member list and the member detail page, and had already drifted
 * into rendering superadmin and förening admin as the *same* chip — same green, same shield —
 * which made the two roles indistinguishable at a glance in the one list where telling them apart
 * is the point. Staff get the solid green chip, because they are the rarest and most powerful
 * thing on the page; a förening admin gets the outlined one; a plain member gets nothing, because
 * a chip on every row is the same as no chips at all.
 */
export function RoleChip({
  isSuperAdmin,
  isAdmin,
}: {
  isSuperAdmin: boolean;
  isAdmin: boolean;
}) {
  if (isSuperAdmin) {
    return (
      <span className="badge solid" title="Grannsams personal — ser och ändrar alla föreningar">
        <Icon name="shield" />
        Superadmin
      </span>
    );
  }
  if (isAdmin) {
    return (
      <span className="badge outline" title="Administratör i den här föreningen">
        <Icon name="users" />
        Styrelse
      </span>
    );
  }
  return null;
}

/** Everything else that can be true about a member, in a fixed order so rows stay comparable. */
export function MemberStateChips({
  banned,
  decision,
}: {
  banned: boolean | null | undefined;
  decision: boolean | null;
}) {
  return (
    <>
      {banned && (
        <span className="badge red">
          <Icon name="ban" />
          Avstängd
        </span>
      )}
      {decision === null && (
        <span className="badge amber">
          <Icon name="clock" />
          Väntar
        </span>
      )}
      {decision === false && <span className="badge grey">Nekad</span>}
    </>
  );
}

/**
 * Which edge accent a member row gets. Only rows that are *not ordinary* get one: scanning a list
 * of eighty members for the two that need a decision should not require reading any of it.
 */
export function memberAccent(member: {
  admin_banned?: boolean | null;
  admin_confirmation_result: boolean | null;
}): string {
  if (member.admin_banned) return " accent-red";
  if (member.admin_confirmation_result === null) return " accent-amber";
  return "";
}
