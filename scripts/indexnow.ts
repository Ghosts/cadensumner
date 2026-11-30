/**
 * Submits the pages this deploy changed to IndexNow. Runs at the end of
 * `bun run deploy`, after `wrangler deploy`:
 *
 *   1. Serves the build that was just deployed with `astro preview` and hashes
 *      every page in its sitemap. Pages render with the committed facts, so a
 *      refreshed number on the live site does not count as a change.
 *   2. Compares the hashes with the ones last submitted, kept in the FACTS KV
 *      namespace under `indexnow:v1` so any machine that deploys sees them.
 *   3. Submits only the new and changed pages, and records a page's hash only
 *      after IndexNow accepts it.
 *
 * With no stored hashes (the first run), it records the current ones and submits
 * nothing. Pass `--dry-run` to print what would be submitted without submitting.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preview } from "astro";
import {
  changedUrls,
  hashPage,
  INDEXNOW_KEY,
  isPageHashes,
  nextState,
  type PageHashes,
  parseSitemap,
  submitUrls,
} from "../src/lib/indexnow.ts";

const STATE_KEY = "indexnow:v1";
const KV = ["--binding", "FACTS", "--remote"];
const dryRun = process.argv.includes("--dry-run");

function wrangler(args: string[]): string {
  const result = spawnSync("bunx", ["wrangler", ...args], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`wrangler ${args.join(" ")} failed:\n${result.stderr}${result.stdout}`);
  }
  return result.stdout;
}

/** The hashes last submitted, or null when nothing has been stored yet. */
function readState(): PageHashes | null {
  // Listing first tells "not stored yet" apart from a failed read.
  const keys: unknown = JSON.parse(wrangler(["kv", "key", "list", "--prefix", STATE_KEY, ...KV]));
  if (!Array.isArray(keys) || !keys.some((key) => key?.name === STATE_KEY)) return null;
  const state: unknown = JSON.parse(wrangler(["kv", "key", "get", STATE_KEY, "--text", ...KV]));
  if (!isPageHashes(state)) throw new Error(`${STATE_KEY} in KV is not a map of URL to hash`);
  return state;
}

function writeState(state: PageHashes): void {
  const dir = mkdtempSync(join(tmpdir(), "indexnow-"));
  try {
    const file = join(dir, "state.json");
    writeFileSync(file, JSON.stringify(state, null, 2));
    wrangler(["kv", "key", "put", STATE_KEY, "--path", file, ...KV]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function hashBuiltPages(): Promise<PageHashes> {
  const server = await preview({ root: process.cwd(), server: { port: 4322 }, logLevel: "error" });
  try {
    const origin = `http://localhost:${server.port}`;
    const get = async (path: string) => {
      const response = await fetch(`${origin}${path}`, { headers: { accept: "text/html" } });
      if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
      return response.text();
    };
    const hashes: PageHashes = {};
    for (const url of parseSitemap(await get("/sitemap.xml"))) {
      hashes[url] = await hashPage(await get(new URL(url).pathname));
    }
    return hashes;
  } finally {
    await server.stop();
  }
}

const current = await hashBuiltPages();
const submitted = readState();

if (submitted === null) {
  if (!dryRun) writeState(current);
  const pages = Object.keys(current).length;
  console.log(
    `IndexNow: no stored hashes, ${dryRun ? "would record" : "recorded"} ${pages} pages.`,
  );
} else {
  const changed = changedUrls(submitted, current);
  if (changed.length === 0) {
    console.log("IndexNow: no page changed.");
  } else if (dryRun) {
    console.log(`IndexNow: would submit ${changed.join(", ")}`);
  } else {
    // IndexNow rejects a submission whose key file is not live, so check it first.
    const keyUrl = new URL(`/${INDEXNOW_KEY}.txt`, changed[0]);
    const live = await fetch(keyUrl).then((response) => response.text());
    if (live.trim() !== INDEXNOW_KEY) throw new Error(`${keyUrl} does not serve the key`);

    const accepted = await submitUrls(changed);
    writeState(nextState(submitted, current, accepted));
    console.log(`IndexNow: submitted ${accepted.length ? accepted.join(", ") : "nothing"}.`);
    if (accepted.length < changed.length) process.exitCode = 1;
  }
}
