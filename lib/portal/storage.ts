/**
 * Resolving a stored image reference to a signed URL.
 *
 * `profiles.avatar_url` holds **full public-object URLs** (`…/object/public/avatars/…`) while the
 * `avatars` bucket is private — fetching one directly returns HTTP 400, measured 2026-12-04. That
 * is not a bug to fix here: the app solved it in `signedImageCache.ts` by extracting the object
 * path out of whatever shape the stored value has and signing that, precisely so the buckets could
 * be flipped from public to private without a data migration. This is the same extraction, so the
 * portal shows the same avatars the app does rather than a page of broken images.
 */
import { portalSupabase } from "./supabase";

/** Object path within `bucket`, from a bare path, a public URL, a signed URL, or an authenticated URL. */
export function extractStoragePath(bucket: string, value: string): string | null {
  for (const marker of [
    `/object/public/${bucket}/`,
    `/object/sign/${bucket}/`,
    `/object/authenticated/${bucket}/`,
  ]) {
    const index = value.indexOf(marker);
    if (index >= 0) return value.slice(index + marker.length).split("?")[0];
  }
  if (value.startsWith("http")) {
    const index = value.indexOf(`/${bucket}/`);
    return index >= 0 ? value.slice(index + bucket.length + 2).split("?")[0] : null;
  }
  return value;
}

/**
 * Sign many stored references in one request, keyed by the ORIGINAL value so callers can look up
 * what they already hold. Values that cannot be resolved are simply absent from the map — every
 * caller has a fallback (initials, a count, a label), and a missing signature must degrade rather
 * than throw.
 */
export async function signStored(
  bucket: string,
  values: (string | null | undefined)[],
  expiresIn = 600,
): Promise<Map<string, string>> {
  const byPath = new Map<string, string>();
  for (const value of values) {
    if (!value) continue;
    const path = extractStoragePath(bucket, value);
    if (path) byPath.set(path, value);
  }
  if (byPath.size === 0) return new Map();

  const supabase = await portalSupabase();
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrls([...byPath.keys()], expiresIn);

  if (error) {
    console.error(`[portal] could not sign ${bucket} objects:`, error);
    return new Map();
  }

  const signed = new Map<string, string>();
  for (const entry of data ?? []) {
    if (!entry.path || !entry.signedUrl) continue;
    const original = byPath.get(entry.path);
    if (original) signed.set(original, entry.signedUrl);
  }
  return signed;
}
