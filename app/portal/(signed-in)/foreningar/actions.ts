"use server";

/**
 * Förening (community) mutations — the super-admin-only capability.
 *
 * `communities_insert WITH CHECK (auth_user_is_super_admin())` is the boundary, so a BRF admin who
 * reached this action would be refused by Postgres. The `isSuperAdmin` check below exists so they
 * are refused with a sentence instead of a 42501.
 *
 * `page_title` is NOT NULL in the schema while `name` is what every list shows, so a blank page
 * title falls back to the name rather than failing the insert on a constraint the admin never
 * chose. `page_cover_path` is left alone: it points into the private `communities` bucket and
 * wants an upload, not a text field.
 */
import { revalidatePath } from "next/cache";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { failWith, succeed } from "@/lib/portal/feedback";

const LIST = "/foreningar";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Five digits, optionally split by one space: 12345 or 123 45, as Swedish postcodes are written. */
const POSTCODE = /^\d{3}\s?\d{2}$/;

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function createCommunity(form: FormData) {
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) return failWith(LIST, "ej-behorig");

  const name = text(form, "name");
  const postcode = text(form, "postcode");
  const pageTitle = text(form, "page_title") || name;
  const pageBody = text(form, "page_body") || null;

  if (!name || !POSTCODE.test(postcode)) return failWith(LIST, "ogiltig");

  const supabase = await portalSupabase();
  const { data, error } = await supabase
    .from("communities")
    .insert({ name, postcode, page_title: pageTitle, page_body: pageBody })
    .select("id")
    .single();

  if (error) {
    const code = (error as { code?: string }).code;
    return failWith(LIST, code === "42501" ? "ej-behorig" : "fel", error);
  }

  revalidatePath(LIST);
  succeed(`${LIST}?forening=${data.id}`, "forening-skapad");
}

export async function updateCommunity(form: FormData) {
  const user = await requirePortalUser();
  if (!user.isSuperAdmin) return failWith(LIST, "ej-behorig");

  const id = text(form, "id");
  const name = text(form, "name");
  const postcode = text(form, "postcode");
  const pageTitle = text(form, "page_title") || name;
  const pageBody = text(form, "page_body") || null;

  if (!UUID.test(id)) return failWith(LIST, "saknas");
  if (!name || !POSTCODE.test(postcode)) return failWith(`${LIST}?forening=${id}`, "ogiltig");

  const supabase = await portalSupabase();
  const { data, error } = await supabase
    .from("communities")
    .update({ name, postcode, page_title: pageTitle, page_body: pageBody })
    .eq("id", id)
    .select("id");

  if (error) {
    const code = (error as { code?: string }).code;
    return failWith(`${LIST}?forening=${id}`, code === "42501" ? "ej-behorig" : "fel", error);
  }
  if (!data || data.length === 0) return failWith(LIST, "saknas");

  revalidatePath(LIST);
  succeed(`${LIST}?forening=${id}`, "forening-uppdaterad");
}
