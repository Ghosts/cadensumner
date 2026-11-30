import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  changedUrls,
  hashPage,
  INDEXNOW_KEY,
  isPageHashes,
  nextState,
  parseSitemap,
  submitUrls,
} from "@/lib/indexnow";

const HOME = "https://cadensumner.com/";
const RESUME = "https://cadensumner.com/resume/";
const NEW = "https://cadensumner.com/new/";

describe("IndexNow key", () => {
  it("is 32 hex characters and served from the site root", () => {
    expect(INDEXNOW_KEY).toMatch(/^[0-9a-f]{32}$/);
    expect(readFileSync(`public/${INDEXNOW_KEY}.txt`, "utf8").trim()).toBe(INDEXNOW_KEY);
  });
});

describe("parseSitemap", () => {
  it("returns every loc", () => {
    const xml = `<urlset><url><loc>${HOME}</loc></url>\n<url><loc> ${RESUME} </loc></url></urlset>`;
    expect(parseSitemap(xml)).toEqual([HOME, RESUME]);
  });
});

describe("hashPage", () => {
  it("ignores build fingerprints in asset names", async () => {
    const page = (hash: string) =>
      `<link href="/_astro/index.${hash}.css"><script src="/_astro/Base.astro_lang.${hash}.js"></script><h1>Hi</h1>`;
    expect(await hashPage(page("C79hHsZk"))).toBe(await hashPage(page("Bgs8dO-C")));
  });

  it("changes when the content changes", async () => {
    expect(await hashPage("<h1>Hi</h1>")).not.toBe(await hashPage("<h1>Hello</h1>"));
  });
});

describe("changedUrls", () => {
  it("returns new and changed pages only", () => {
    const submitted = { [HOME]: "a", [RESUME]: "b" };
    expect(changedUrls(submitted, { [HOME]: "a", [RESUME]: "c", [NEW]: "d" })).toEqual([
      RESUME,
      NEW,
    ]);
    expect(changedUrls(submitted, { ...submitted })).toEqual([]);
  });
});

describe("nextState", () => {
  const submitted = { [HOME]: "a", [RESUME]: "b" };
  const current = { [HOME]: "a2", [RESUME]: "b2", [NEW]: "c" };

  it("records accepted pages and keeps the old hash for the rest, so they are retried", () => {
    expect(nextState(submitted, current, [HOME])).toEqual({ [HOME]: "a2", [RESUME]: "b" });
    expect(changedUrls(nextState(submitted, current, [HOME]), current)).toEqual([RESUME, NEW]);
  });

  it("records everything once all changes are accepted", () => {
    expect(nextState(submitted, current, [HOME, RESUME, NEW])).toEqual(current);
  });

  it("drops pages that left the sitemap", () => {
    expect(nextState(submitted, { [HOME]: "a" }, [])).toEqual({ [HOME]: "a" });
  });
});

describe("isPageHashes", () => {
  it("accepts a map of URL to hash and nothing else", () => {
    expect(isPageHashes({ [HOME]: "a" })).toBe(true);
    expect(isPageHashes({ [HOME]: 1 })).toBe(false);
    expect(isPageHashes([HOME])).toBe(false);
    expect(isPageHashes(null)).toBe(false);
  });
});

describe("submitUrls", () => {
  it("posts the host, key, key location and URLs", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 202 }));
    expect(await submitUrls([HOME, RESUME], fetcher)).toEqual([HOME, RESUME]);
    const [endpoint, init] = fetcher.mock.calls[0] ?? [];
    expect(endpoint).toBe("https://api.indexnow.org/indexnow");
    expect(JSON.parse(String(init?.body))).toEqual({
      host: "cadensumner.com",
      key: INDEXNOW_KEY,
      keyLocation: `https://cadensumner.com/${INDEXNOW_KEY}.txt`,
      urlList: [HOME, RESUME],
    });
  });

  it("accepts nothing when IndexNow refuses", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetcher = vi.fn<typeof fetch>(async () => new Response("bad key", { status: 403 }));
    expect(await submitUrls([HOME], fetcher)).toEqual([]);
  });

  it("sends nothing for an empty list", async () => {
    const fetcher = vi.fn<typeof fetch>();
    expect(await submitUrls([], fetcher)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
