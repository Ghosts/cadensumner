/**
 * IndexNow tells Bing and the other participating search engines that a page
 * changed, so they recrawl it without waiting. `scripts/indexnow.ts` runs this
 * after each deploy and submits only the pages whose content changed since the
 * last successful submission. https://www.indexnow.org/documentation
 *
 * Imported by a Node script, so it uses relative imports only.
 */

/** Public by design: search engines check it against `/<key>.txt`, which is in public/. */
export const INDEXNOW_KEY = "bae180f59e9d376da401befd5b9ba8ec";

const ENDPOINT = "https://api.indexnow.org/indexnow";
/** The most URLs IndexNow accepts in one request. */
const BATCH_SIZE = 10_000;

/** Content hash of each page, by absolute URL. */
export type PageHashes = Record<string, string>;

/** The absolute URLs listed in a sitemap. */
export function parseSitemap(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].flatMap((match) =>
    match[1] ? [match[1]] : [],
  );
}

/**
 * Hashes a page's HTML. Build fingerprints in asset names (`/_astro/main.C79hHsZk.js`)
 * are removed first, so a change to a script or stylesheet alone does not count
 * as a change to the page.
 */
export async function hashPage(html: string): Promise<string> {
  const normalized = html.replace(/(\/_astro\/[^"'\s()]+?)\.[\w-]{8}(\.\w+)/g, "$1$2");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Pages that are new or whose hash changed since the last submission. */
export function changedUrls(submitted: PageHashes, current: PageHashes): string[] {
  return Object.keys(current).filter((url) => submitted[url] !== current[url]);
}

/**
 * What to store after a run. A page records its new hash only once it has been
 * submitted (or was unchanged), so a failed submission is retried next deploy.
 * Pages no longer in the sitemap are dropped.
 */
export function nextState(
  submitted: PageHashes,
  current: PageHashes,
  accepted: readonly string[],
): PageHashes {
  const state: PageHashes = {};
  for (const [url, hash] of Object.entries(current)) {
    if (accepted.includes(url) || submitted[url] === hash) state[url] = hash;
    else if (submitted[url] !== undefined) state[url] = submitted[url];
  }
  return state;
}

export function isPageHashes(value: unknown): value is PageHashes {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((hash) => typeof hash === "string")
  );
}

/**
 * Submits URLs, all on one host, in batches. Returns the URLs IndexNow accepted
 * (200 or 202) and logs the rest.
 */
export async function submitUrls(
  urls: readonly string[],
  fetcher: typeof fetch = fetch,
): Promise<string[]> {
  const first = urls[0];
  if (!first) return [];
  const host = new URL(first).host;
  const accepted: string[] = [];
  for (let start = 0; start < urls.length; start += BATCH_SIZE) {
    const urlList = urls.slice(start, start + BATCH_SIZE);
    const response = await fetcher(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host,
        key: INDEXNOW_KEY,
        keyLocation: `https://${host}/${INDEXNOW_KEY}.txt`,
        urlList,
      }),
    });
    if (response.status === 200 || response.status === 202) accepted.push(...urlList);
    else console.warn(`IndexNow answered ${response.status}: ${await response.text()}`);
  }
  return accepted;
}
