import { PORTAL_PATHS } from "@/lib/portal/config";
import { Icon } from "../../(signed-in)/Icon";

export const metadata = { title: "Logga in" };

/**
 * One way in: BankID on another device, by QR.
 *
 * "BankID på den här enheten" was offered here and is gone. It hands off to a `bankid://` URL, which
 * needs the BankID desktop program installed and associated with the browser; on a machine without
 * it the browser silently does nothing and the user is left on a dead page with no error to read.
 * Admins work on shared or managed laptops where that program is mostly absent, so the option
 * failed more often than it worked, and a login screen that offers a button that does nothing is
 * worse than one that offers a single button that always works. The QR flow needs only the phone
 * every admin already has BankID on. If same-device is ever wanted back, it needs detection of
 * whether the handler exists, not just the link — `BANKID_ACR.sameDevice` is still exported.
 */
const ERRORS: Record<string, string> = {
  nekad: "Inloggningen avbröts i BankID.",
  sessionen: "Inloggningen tog för lång tid. Försök igen.",
  inloggning: "Det gick inte att logga in. Försök igen.",
  konfiguration: "Inloggningen är inte konfigurerad. Hör av dig till Grannsam.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ fel?: string }>;
}) {
  const { fel } = await searchParams;
  const message = fel ? (ERRORS[fel] ?? ERRORS.inloggning) : null;

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="logo">
          <Icon name="shield" size={27} />
        </div>
        <div className="mark">Grannsam</div>
        <h1>Adminportalen</h1>
        <p>För föreningens styrelse och Grannsams personal.</p>

        {message && (
          <div className="auth-error" role="alert">
            <Icon name="cross" size={17} />
            <span>{message}</span>
          </div>
        )}

        <ol className="auth-steps">
          <li>
            <span className="n">1</span>
            <span>Tryck på knappen nedan — en QR-kod visas.</span>
          </li>
          <li>
            <span className="n">2</span>
            <span>Öppna BankID-appen i telefonen och tryck på QR-symbolen.</span>
          </li>
          <li>
            <span className="n">3</span>
            <span>Skanna koden och legitimera dig. Sidan loggar in dig automatiskt.</span>
          </li>
        </ol>

        <a className="btn" href={PORTAL_PATHS.bankidStart}>
          <Icon name="shield" size={18} />
          Logga in med mobilt BankID
        </a>

        <p className="auth-foot">
          Du behöver ett Grannsam-konto och din förening måste ha gjort dig till administratör.
          Konton skapas i Grannsam-appen.
        </p>
      </div>
    </div>
  );
}
