/**
 * smoke-content-service: live-staging verification of the §3.5 HTTP contract
 * for `GET /v1/content` (plan Task D3 / spec CP1). Run manually against a
 * real deployed URL once staging exists — never in CI/unit tests, and never
 * requiring cloud credentials itself (it only speaks HTTP to whatever URL
 * it's given).
 *
 * Usage:
 *   SMOKE_BASE_URL=https://staging.example.com pnpm exec tsx tooling/smoke-content-service.ts
 *
 * Exits non-zero on any failed assertion (missing `SMOKE_BASE_URL`, non-200,
 * malformed `ETag`, missing `max-age=300`, or no `304` on replay with
 * `If-None-Match`).
 */
import { pathToFileURL } from 'node:url';

export const CONTENT_PATH = '/v1/content';

/**
 * `"v<contentVersion>-<sha256[0..8]>"` — the exact §3.5 ETag shape, quotes
 * included, with an optional leading `W/` tolerated: a CDN (Cloudflare) may
 * rewrite a strong ETag to a weak one when it recompresses the response on
 * the way through. The origin's own comparison (`app/v1/content/route.ts`,
 * frozen §3.5) is untouched — this tolerance is smoke-script-only, checking
 * the shape of whatever the edge actually served.
 */
const ETAG_RE = /^(W\/)?"v\d+-[0-9a-f]{8}"$/;

export interface SmokeResult {
  ok: boolean;
  failures: string[];
}

/**
 * Pure assertion logic against an injected `fetchFn` — no network access of
 * its own, so this is fully unit-testable without a real staging deployment.
 * Never throws: every failure is collected into `failures` and reflected in
 * `ok`, so the CLI wrapper below decides the exit code from the result.
 */
export async function runSmoke(baseUrl: string, fetchFn: typeof fetch): Promise<SmokeResult> {
  const failures: string[] = [];
  const url = `${baseUrl.replace(/\/+$/, '')}${CONTENT_PATH}`;

  let first: Response;
  try {
    first = await fetchFn(url);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, failures: [`network error fetching ${url}: ${reason}`] };
  }

  if (first.status !== 200) {
    failures.push(`expected 200 from ${url}, got ${first.status}`);
  }

  const etag = first.headers.get('etag');
  if (!etag || !ETAG_RE.test(etag)) {
    failures.push(`ETag header missing or malformed (expected "v<N>-<8 hex>"): ${JSON.stringify(etag)}`);
  }

  const cacheControl = first.headers.get('cache-control');
  if (!cacheControl || !cacheControl.includes('max-age=300')) {
    failures.push(`Cache-Control header missing "max-age=300": ${JSON.stringify(cacheControl)}`);
  }

  if (etag) {
    let second: Response;
    try {
      second = await fetchFn(url, { headers: { 'If-None-Match': etag } });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      failures.push(`network error on If-None-Match replay: ${reason}`);
      return { ok: failures.length === 0, failures };
    }

    if (second.status !== 304) {
      failures.push(`expected 304 on replay with If-None-Match: ${etag}, got ${second.status}`);
    }
  } else {
    failures.push('skipped 304 replay check: no ETag from the first request');
  }

  return { ok: failures.length === 0, failures };
}

async function main(): Promise<void> {
  const baseUrl = process.env.SMOKE_BASE_URL;

  if (!baseUrl) {
    console.error('smoke-content-service: missing SMOKE_BASE_URL');
    process.exitCode = 1;
    return;
  }

  const result = await runSmoke(baseUrl, fetch);

  if (!result.ok) {
    console.error(`smoke-content-service: FAILED\n  - ${result.failures.join('\n  - ')}`);
    process.exitCode = 1;
    return;
  }

  console.log(`smoke-content-service: OK (${baseUrl}${CONTENT_PATH})`);
}

// Only run when executed directly (`tsx tooling/smoke-content-service.ts`),
// not when imported by a test module — same guard as generate-seed.ts /
// payload-budget.ts, so importing this file for `runSmoke` never triggers a
// real network call or a `process.exitCode` side effect.
const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  void main();
}
