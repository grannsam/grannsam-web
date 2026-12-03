import { PORTAL_PATHS } from "@/lib/portal/config";

export const metadata = { title: "Ingen åtkomst" };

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
          <button type="submit" className="btn" style={{ width: "100%", border: "none", font: "inherit", fontWeight: 600, cursor: "pointer" }}>
            Tillbaka till inloggning
          </button>
        </form>
      </div>
    </div>
  );
}
