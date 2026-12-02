/** Isomorphic media URL builder. No credentials, safe in client bundles. */
export function mediaUrlFromBase(baseUrl: string | undefined, key: string | null | undefined): string | null {
  if (!key) return null;
  // Seed data and demos often use hosted images directly (Unsplash, a CDN).
  // Never prefix those with the R2 base URL.
  if (/^https?:\/\//i.test(key)) return key;
  if (!baseUrl) return null;
  const base = baseUrl.replace(/\/+$/, "");
  const path = key.split("/").map(encodeURIComponent).join("/");
  return `${base}/${path}`;
}
