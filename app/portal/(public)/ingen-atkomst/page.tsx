import { PORTAL_PATHS } from "@/lib/portal/config";
import { Icon } from "../../(signed-in)/Icon";

export const metadata = { title: "Ingen åtkomst" };

/**
 * Two reasons to be here, told apart only as coarsely as is safe: no Grannsam account at all, or an
 * account without admin rights. Neither message says anything about whether a particular
 * personnummer exists in the system.
 */
export default async function NoAccessPage({
  searchParams,
}: {
  searchParams: Promise<{ orsak?: string }>;
}) {
  const { orsak } = await searchParams;
  const noAccount = orsak === "inget-konto";

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="logo" style={{ background: "var(--line-soft)", color: "var(--muted)" }}>
          <Icon name="ban" size={27} />
        </div>
        <div className="mark">Grannsam</div>
        <h1>Ingen åtkomst</h1>
        {noAccount ? (
          <p>
            Vi hittade inget Grannsam-konto kopplat till det BankID du använde. Konton skapas i
            Grannsam-appen — när du har ett konto och din förening har gjort dig till administratör
            kan du logga in här.
          </p>
        ) : (
          <p>
            Ditt konto har inte behörighet till adminportalen. Den är i den här versionen bara öppen
            för föreningens administratörer och Grannsams personal. Du kan fortsätta använda
            Grannsam i appen som vanligt.
          </p>
        )}

        <form action={PORTAL_PATHS.signOut} method="post">
          <button type="submit" className="btn secondary" style={{ width: "100%" }}>
            <Icon name="back" size={17} />
            Tillbaka till inloggning
          </button>
        </form>
      </div>
    </div>
  );
}
