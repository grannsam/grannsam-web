import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { formatDate, preview } from "@/lib/portal/format";
import { CRM_REPLY_TO, PLACEHOLDERS, renderTemplate } from "@/lib/portal/crm";
import { Alert } from "../../Alert";
import { Icon } from "../../Icon";
import { Empty, Section } from "../../Section";
import { createTemplate, updateTemplate } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mallar" };

/**
 * The outreach templates.
 *
 * This page exists because the seeded template had already been rewritten directly in the database
 * by the time the portal came to read it — subject, body and all. That is a reasonable thing to
 * want and an unreasonable way to get it: an editor here means the text can be changed without SQL,
 * and the change is visible to whoever sends the next mail.
 *
 * The preview is rendered against a made-up förening, deliberately. A template is edited before you
 * know who it is going to, and the thing worth checking is whether the placeholders land in the
 * right places — which a real name would make harder to see, not easier.
 */

interface Template {
  id: string;
  name: string;
  slug: string;
  kind: string;
  subject_template: string;
  body_template: string;
  is_active: boolean;
  updated_at: string | null;
}

const SAMPLE = { name: "Brf Exempelgården", city: "Sundbyberg" };

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) notFound();

  const supabase = await portalSupabase();
  const { data, error } = await supabase
    .from("crm_email_templates")
    .select("id, name, slug, kind, subject_template, body_template, is_active, updated_at")
    .order("is_active", { ascending: false })
    .order("name");

  if (error) console.error("[portal] could not list CRM templates:", error);
  const templates = (data ?? []) as Template[];

  const selectedId = typeof params.mall === "string" ? params.mall : null;
  const selected = templates.find((t) => t.id === selectedId) ?? null;

  return (
    <>
      <Link className="back-link" href="/crm">
        <Icon name="back" size={16} />
        CRM
      </Link>

      <h1>Mallar</h1>
      <p className="lede">
        Texten i utskicken. Portalen fyller i platshållarna per förening och visar resultatet innan
        något skickas.
      </p>

      <Alert searchParams={params} />

      {error && (
        <div className="stop" role="status">
          <Icon name="cross" size={19} />
          <div>
            <strong>Mallarna kunde inte läsas</strong>
            Om <code>crm_email_templates</code> inte finns i den här databasen behöver appens
            CRM-migrationer köras mot den först. Felet ligger i serverloggen.
          </div>
        </div>
      )}

      <Section icon="mail" title="Mallar" count={templates.length}>
        {templates.length === 0 ? (
          <Empty icon="mail">Ingen mall än.</Empty>
        ) : (
          <ul className="stack">
            {templates.map((template) => (
              <li
                key={template.id}
                className={`tile${template.id === selectedId ? " accent-green" : ""}`}
              >
                <span className={`lead${template.is_active ? "" : " grey"}`} aria-hidden="true">
                  <Icon name="mail" size={19} />
                </span>
                <div className="grow">
                  <div className="title">
                    <Link href={`/crm/mallar?mall=${template.id}`}>{template.name}</Link>
                    {template.is_active ? (
                      <span className="badge green">Aktiv</span>
                    ) : (
                      <span className="badge grey">Inaktiv</span>
                    )}
                  </div>
                  <div className="sub clamp">{template.subject_template}</div>
                  <div className="meta">
                    <code>{template.slug}</code>
                    <span className="dot" aria-hidden="true">
                      ·
                    </span>
                    {template.kind}
                    <span className="dot" aria-hidden="true">
                      ·
                    </span>
                    ändrad {formatDate(template.updated_at)}
                  </div>
                </div>
                <div className="actions">
                  <Link
                    className="btn secondary small icon"
                    href={`/crm/mallar?mall=${template.id}`}
                    title="Ändra mallen"
                    aria-label="Ändra mallen"
                  >
                    <Icon name="pencil" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {selected && (
        <Section icon="pencil" title={`Ändra ${selected.name}`}>
          <div className="panel pad">
            <form action={updateTemplate} className="form">
              <input type="hidden" name="id" value={selected.id} />
              <TemplateFields template={selected} />
              <div className="btn-row">
                <button type="submit" className="btn">
                  <Icon name="check" size={17} />
                  Spara
                </button>
                <Link className="btn secondary" href="/crm/mallar">
                  Avbryt
                </Link>
              </div>
            </form>
          </div>

          <div className="panel pad" style={{ marginTop: 12 }}>
            <div className="compose">
              <p className="to">
                Förhandsvisning för <strong>{SAMPLE.name}</strong> i {SAMPLE.city}
              </p>
              <div className="subject">{renderTemplate(selected.subject_template, SAMPLE)}</div>
              <pre className="draft">{renderTemplate(selected.body_template, SAMPLE)}</pre>
            </div>
          </div>
        </Section>
      )}

      <div className="section">
        <details className="disclosure">
          <summary>
            <span className="marker" aria-hidden="true">
              <Icon name="plus" size={17} />
            </span>
            Ny mall
          </summary>
          <div className="body">
            <form action={createTemplate} className="form">
              <div className="field">
                <label htmlFor="slug">Slug</label>
                <input
                  id="slug"
                  name="slug"
                  type="text"
                  required
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  placeholder="uppfoljning-efter-tva-veckor"
                />
                <span className="help">
                  Små bokstäver och bindestreck. Används som nyckel och kan inte ändras sedan.
                </span>
              </div>
              <TemplateFields template={null} />
              <div className="btn-row">
                <button type="submit" className="btn">
                  <Icon name="plus" size={17} />
                  Skapa mall
                </button>
              </div>
            </form>
          </div>
        </details>
      </div>

      <div className="notice">
        <Icon name="shield" size={18} />
        <div>
          <strong>Platshållare</strong>
          {PLACEHOLDERS.join(", ")}. <code>{"{{city_phrase}}"}</code> blir
          &nbsp;<em>&nbsp;i Sundbyberg</em> med inledande blanksteg, eller ingenting om orten saknas —
          den är gjord för att skrivas direkt efter <code>{"{{brf_name}}"}</code>.{" "}
          <code>{"{{reply_to}}"}</code> blir <strong>{CRM_REPLY_TO}</strong>. En platshållare som
          inte känns igen lämnas kvar som den är, synlig i förhandsvisningen, och då går mejlet inte
          att registrera som skickat.
        </div>
      </div>
    </>
  );
}

function TemplateFields({ template }: { template: Template | null }) {
  const key = template?.id ?? "new";
  return (
    <>
      <div className="field">
        <label htmlFor={`name-${key}`}>Namn</label>
        <input
          id={`name-${key}`}
          name="name"
          type="text"
          required
          maxLength={120}
          defaultValue={template?.name ?? ""}
          placeholder="Första utskick"
        />
        <span className="help">Bara för din egen skull — syns aldrig i mejlet.</span>
      </div>
      {!template && (
        <div className="field">
          <label htmlFor={`kind-${key}`}>Typ</label>
          <input
            id={`kind-${key}`}
            name="kind"
            type="text"
            defaultValue="first_outreach"
            placeholder="first_outreach"
          />
        </div>
      )}
      <div className="field">
        <label htmlFor={`subject-${key}`}>Ämnesrad</label>
        <input
          id={`subject-${key}`}
          name="subject_template"
          type="text"
          required
          maxLength={200}
          defaultValue={template?.subject_template ?? ""}
          placeholder="För ett starkare grannskap"
        />
      </div>
      <div className="field">
        <label htmlFor={`body-${key}`}>Brödtext</label>
        <textarea
          id={`body-${key}`}
          name="body_template"
          required
          defaultValue={template?.body_template ?? ""}
          style={{ minHeight: 260, fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontSize: 13.5 }}
          placeholder={"Hej,\n\n…\n\nVänliga hälsningar,\nGrannsam\n{{reply_to}}"}
        />
        <span className="help">
          {template
            ? `Nu: ${preview(template.body_template, 70)}`
            : "Platshållarna står längst ner på sidan."}
        </span>
      </div>
      <div className="field checkbox">
        <input
          id={`active-${key}`}
          name="is_active"
          type="checkbox"
          defaultChecked={template ? template.is_active : true}
        />
        <label htmlFor={`active-${key}`}>Aktiv — kan väljas för utskick</label>
      </div>
    </>
  );
}
