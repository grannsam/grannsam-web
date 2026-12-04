import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { formatDate } from "@/lib/portal/format";
import { Alert } from "../Alert";
import { Icon } from "../Icon";
import { createCommunity, updateCommunity } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Föreningar" };

interface Community {
  id: string;
  name: string;
  postcode: string | null;
  page_title: string | null;
  page_body: string | null;
  created_at: string | null;
}

export default async function ForeningarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requirePortalUser();

  // notFound(), not a redirect to /ingen-atkomst: a BRF admin is allowed in the portal, just not
  // here, and 404 says "no such page for you" without confirming what lives at it. The nav does
  // not show this item to them either, so arriving here is either curiosity or a stale link.
  if (!user.isSuperAdmin) notFound();

  const supabase = await portalSupabase();
  const { data, error } = await supabase
    .from("communities")
    .select("id, name, postcode, page_title, page_body, created_at")
    .order("name");

  if (error) console.error("[portal] could not list communities:", error);
  const communities = (data ?? []) as Community[];

  const selectedId = typeof params.forening === "string" ? params.forening : null;
  const selected = communities.find((c) => c.id === selectedId) ?? null;

  // Member counts, one query rather than one per förening.
  const { data: memberRows } = await supabase
    .from("profiles")
    .select("community_id")
    .is("deleted_at", null);
  const counts = new Map<string, number>();
  for (const row of (memberRows ?? []) as { community_id: string | null }[]) {
    if (row.community_id) counts.set(row.community_id, (counts.get(row.community_id) ?? 0) + 1);
  }

  return (
    <>
      <h1>Föreningar</h1>
      <p className="lede">
        Alla föreningar på plattformen. Bara Grannsams personal ser den här sidan.
      </p>

      <Alert searchParams={params} />

      <div className="section" style={{ marginTop: 0 }}>
        <h2>
          <span className="mark">
            <Icon name="building" size={16} />
          </span>
          Alla föreningar <span className="badge grey">{communities.length}</span>
        </h2>
        {communities.length === 0 ? (
          <div className="empty">Inga föreningar än.</div>
        ) : (
          <ul className="stack">
            {communities.map((community) => (
              <li key={community.id} className="tile">
                <span className="lead" aria-hidden="true">
                  <Icon name="building" size={19} />
                </span>
                <div className="grow">
                  <div className="title">{community.name}</div>
                  <div className="meta">
                    <Icon name="map-pin" size={14} />
                    {community.postcode ?? "—"}
                    <span aria-hidden="true">·</span>
                    <Icon name="users" size={14} />
                    {counts.get(community.id) ?? 0} medlemmar
                    <span aria-hidden="true">·</span>
                    {formatDate(community.created_at)}
                  </div>
                </div>
                <div className="actions">
                  <Link className="btn secondary small" href={`/medlemmar?forening=${community.id}`}>
                    <Icon name="users" />
                    Medlemmar
                  </Link>
                  <Link className="btn secondary small" href={`/anslag?forening=${community.id}`}>
                    <Icon name="megaphone" />
                    Anslag
                  </Link>
                  <Link className="btn secondary small" href={`/foreningar?forening=${community.id}`}>
                    <Icon name="pencil" />
                    Ändra
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {selected && (
        <div className="section">
          <h2>
            <span className="mark">
            <Icon name="pencil" size={16} />
          </span>
            Ändra {selected.name}
          </h2>
          <p className="hint">
            Namnet syns överallt i appen. Rubrik och text visas på föreningens egen sida.
          </p>
          <div className="panel pad">
            <form action={updateCommunity} className="form">
              <input type="hidden" name="id" value={selected.id} />
              <CommunityFields community={selected} />
              <div className="btn-row">
                <button type="submit" className="btn">
                  <Icon name="check" size={17} />
                  Spara
                </button>
                <Link className="btn secondary" href="/foreningar">Avbryt</Link>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="section">
        <details className="disclosure">
          <summary>
            <Icon name="plus" size={18} className="marker" />
            Lägg upp en ny förening
          </summary>
          <div className="body">
            <p className="hint">
              Föreningen blir direkt valbar vid registrering i appen, så lägg bara upp den när den
              faktiskt ska börja användas.
            </p>
            <form action={createCommunity} className="form">
              <CommunityFields community={null} />
              <div className="btn-row">
                <button type="submit" className="btn">
                  <Icon name="building" size={17} />
                  Skapa förening
                </button>
              </div>
            </form>
          </div>
        </details>
      </div>
    </>
  );
}

function CommunityFields({ community }: { community: Community | null }) {
  return (
    <>
      <div className="field">
        <label htmlFor={`name-${community?.id ?? "new"}`}>Namn</label>
        <input
          id={`name-${community?.id ?? "new"}`}
          name="name"
          type="text"
          required
          maxLength={120}
          defaultValue={community?.name ?? ""}
          placeholder="Brf Exempel"
        />
      </div>
      <div className="field">
        <label htmlFor={`postcode-${community?.id ?? "new"}`}>Postnummer</label>
        <input
          id={`postcode-${community?.id ?? "new"}`}
          name="postcode"
          type="text"
          required
          inputMode="numeric"
          pattern="\d{3}\s?\d{2}"
          defaultValue={community?.postcode ?? ""}
          placeholder="123 45"
          style={{ maxWidth: 160 }}
        />
        <span className="help">Fem siffror, med eller utan mellanslag.</span>
      </div>
      <div className="field">
        <label htmlFor={`page_title-${community?.id ?? "new"}`}>Rubrik på föreningssidan</label>
        <input
          id={`page_title-${community?.id ?? "new"}`}
          name="page_title"
          type="text"
          maxLength={160}
          defaultValue={community?.page_title ?? ""}
          placeholder="Lämna tomt för att använda namnet"
        />
      </div>
      <div className="field">
        <label htmlFor={`page_body-${community?.id ?? "new"}`}>Text på föreningssidan</label>
        <textarea
          id={`page_body-${community?.id ?? "new"}`}
          name="page_body"
          defaultValue={community?.page_body ?? ""}
          placeholder="Valfri presentation av föreningen."
        />
      </div>
    </>
  );
}
