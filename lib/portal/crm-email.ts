/**
 * The first-outreach mail. Subject, plain text and HTML live in this repo and change by commit.
 * The CRM does not read them from `crm_email_templates`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { CRM_REPLY_TO } from "./crm";
import { SITE_URL } from "@/lib/site";

export const FIRST_OUTREACH_SUBJECT = "För ett starkare grannskap";

export const FIRST_OUTREACH_TEXT = `För ett starkare grannskap

Grannsam samlar kommunikation, ärenden och dokument i en trygg och lättanvänd app för er förening.

495 kr/månad för föreningen. Fritt för de boende.

Svara på det här mejlet om ni vill veta mer. Vill ni inte bli kontaktade, svara med "avregistrera".`;

const HTML_FILE = "marketing-forening-sv.html";
let htmlCache: string | null = null;

export function crmEmailAssetBase(): string {
  return `${SITE_URL}/email/marketing`;
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (whole, rawKey: string) => {
    const value = values[rawKey.toLowerCase()];
    return value ? value : whole;
  });
}

export function firstOutreachHtml(): string {
  if (!htmlCache) {
    htmlCache = readFileSync(path.join(process.cwd(), "lib/portal/crm-email", HTML_FILE), "utf8");
  }
  return fill(htmlCache, {
    asset_base: crmEmailAssetBase(),
    unsubscribe_url: `mailto:${CRM_REPLY_TO}?subject=${encodeURIComponent("Avregistrera från Grannsam")}`,
  });
}
