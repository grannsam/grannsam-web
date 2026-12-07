import { readFileSync } from "node:fs";
import path from "node:path";
import { SITE_URL } from "@/lib/site";

function fill(template: string, values: Record<string, string | null | undefined>): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (whole, rawKey: string) => {
    const value = values[rawKey.toLowerCase()];
    return value == null || value === "" ? whole : value;
  });
}

/** HTML bodies owned by the portal, keyed by `crm_email_templates.slug`. */
const HTML_BY_SLUG: Record<string, string> = {
  "first-outreach-standard": "marketing-forening-sv.html",
};

const cache = new Map<string, string>();

export function crmEmailAssetBase(): string {
  return `${SITE_URL}/email/marketing`;
}

export function loadCrmHtmlTemplate(slug: string): string | null {
  const file = HTML_BY_SLUG[slug];
  if (!file) return null;
  const hit = cache.get(file);
  if (hit) return hit;
  const full = path.join(process.cwd(), "lib/portal/crm-email", file);
  const html = readFileSync(full, "utf8");
  cache.set(file, html);
  return html;
}

export function renderCrmEmailBody(opts: {
  slug: string;
  bodyTemplate: string;
  values: Record<string, string | null | undefined>;
}): { html: string | null; text: string } {
  const values = {
    ...opts.values,
    asset_base: crmEmailAssetBase(),
    unsubscribe_url:
      opts.values.unsubscribe_url ??
      `mailto:${opts.values.reply_to ?? "info@grannsam.nu"}?subject=${encodeURIComponent("Avregistrera från Grannsam")}`,
  };

  const htmlSource = loadCrmHtmlTemplate(opts.slug);
  const html = htmlSource ? fill(htmlSource, values) : null;
  const text = fill(opts.bodyTemplate, values);
  return { html, text };
}
