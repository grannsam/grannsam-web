import Link from "next/link";
import { PORTAL_PATHS } from "@/lib/portal/config";

export const metadata = { title: "Logga in" };

/**
 * Error copy is deliberately coarse. `?fel=` carries a category, never a reason specific to the
 * person — "no account for this personnummer" and "that account is not an admin" must not be
 * distinguishable from outside. The specific cause is in the server log.
 */
const MESSAGES: Record<string, string> = {
  avbruten: "Inloggningen avbröts.",
  sessionen:
    "Inloggningen kunde inte slutföras. Den kan ha tagit för lång tid, eller påbörjats i en annan flik. Försök igen.",
  konfiguration: "Inloggningen är inte konfigurerad. Kontakta Grannsam.",
  inloggning: "Något gick fel vid inloggningen. Försök igen.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ fel?: string }>;
}) {
  const { fel } = await searchParams;
  const message = fel ? (MESSAGES[fel] ?? MESSAGES.inloggning) : null;

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1>Grannsam Admin</h1>
        <p>Logga in med BankID. Portalen är till för styrelser och Grannsams personal.</p>

        {message && <div className="auth-error" role="alert">{message}</div>}

        <Link className="btn" href={PORTAL_PATHS.bankidStart} prefetch={false}>
          Logga in med BankID
        </Link>
        <Link className="alt" href={`${PORTAL_PATHS.bankidStart}?metod=samma-enhet`} prefetch={false}>
          Använd BankID på den här enheten
        </Link>
      </div>
    </div>
  );
}
