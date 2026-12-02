/** Isomorphic media URL builder. No credentials, safe in client bundles. */
export function mediaUrlFromBase(baseUrl: string | undefined, key: string | null | undefined): string | null {
  if (!baseUrl || !key) return null;
  const base = baseUrl.replace(/\/+$/, "");
  const path = key.split("/").map(encodeURIComponent).join("/");
  return `${base}/${path}`;
}
