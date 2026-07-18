/**
 * generate-seed: build-time export of the currently published content
 * snapshot into `packages/content-client/seed/seed.json` (plan D8).
 *
 * The seed pack is generated, never hand-written, so it can never drift from
 * the schema the content service actually serves. Workstream D (the content
 * service) doesn't exist yet, so this is deliberately a pure, testable
 * function with an injectable `fetch` — no network call happens in tests,
 * and this script is not wired into any app build yet (that wiring is a
 * later workstream).
 *
 * Usage:
 *   node --experimental-strip-types tooling/generate-seed.ts [baseUrl]
 *   CONTENT_BASE_URL=https://content.example.com node --experimental-strip-types tooling/generate-seed.ts
 *
 * NOTE: as of this writing, running the line above via plain `node
 * --experimental-strip-types` fails with ERR_MODULE_NOT_FOUND — a pre-existing
 * issue in `@wordfall/content-schema`'s `src/index.ts` (Task C1), whose
 * relative re-exports (e.g. `from './schema'`) omit the `.ts` extension that
 * Node's native type-stripping loader requires (unlike the `moduleResolution:
 * bundler` resolution vitest/tsc use elsewhere in this repo, which allows
 * extensionless imports). `generateSeed` itself is fully covered by
 * `generate-seed.test.ts` under vitest, where this doesn't apply. Whichever
 * task wires this script into a real build (Workstream D) will need to either
 * fix content-schema's extensionless exports or run this through a
 * bundler-resolution runner (e.g. `tsx`) instead of raw `node
 * --experimental-strip-types`.
 *
 * Fails the build (non-zero exit) on network error, a non-2xx response, an
 * unparseable body, or a schema-invalid payload (`parseSnapshot` → `null`).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseSnapshot, type ContentSnapshot } from '@wordfall/content-schema';

export const CONTENT_PATH = '/v1/content';

export const DEFAULT_OUTPUT_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'packages',
  'content-client',
  'seed',
  'seed.json'
);

export interface GenerateSeedOptions {
  baseUrl: string;
  fetchFn: typeof fetch;
  outputPath?: string;
}

/**
 * Fetches the published snapshot from `${baseUrl}${CONTENT_PATH}`, validates
 * it with `parseSnapshot`, and writes the validated JSON to `outputPath`
 * (default `packages/content-client/seed/seed.json`, creating parent
 * directories as needed). Throws on any failure — network error, non-2xx
 * response, unparseable body, or schema-invalid payload — and never writes a
 * partial or invalid file in any of those cases.
 */
export async function generateSeed(options: GenerateSeedOptions): Promise<ContentSnapshot> {
  const { baseUrl, fetchFn, outputPath = DEFAULT_OUTPUT_PATH } = options;
  const url = `${baseUrl.replace(/\/+$/, '')}${CONTENT_PATH}`;

  let response: Response;
  try {
    response = await fetchFn(url);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`generate-seed: network error fetching ${url}: ${reason}`);
  }

  if (!response.ok) {
    throw new Error(`generate-seed: ${url} responded ${response.status} ${response.statusText}`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`generate-seed: could not parse response body from ${url} as JSON: ${reason}`);
  }

  const snapshot = parseSnapshot(body);
  if (snapshot === null) {
    throw new Error(`generate-seed: payload from ${url} failed schema validation (parseSnapshot returned null)`);
  }

  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

  return snapshot;
}

function resolveBaseUrl(argv: readonly string[]): string | undefined {
  return argv[2] ?? process.env.CONTENT_BASE_URL;
}

async function main(): Promise<void> {
  const baseUrl = resolveBaseUrl(process.argv);

  if (!baseUrl) {
    console.error('generate-seed: missing base URL — pass it as the first CLI arg or set CONTENT_BASE_URL');
    process.exitCode = 1;
    return;
  }

  try {
    const snapshot = await generateSeed({ baseUrl, fetchFn: fetch });
    console.log(`generate-seed: wrote ${DEFAULT_OUTPUT_PATH} (contentVersion ${snapshot.contentVersion})`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

// Only run when executed directly (`node ... generate-seed.ts`), not when
// imported by a test module -- otherwise importing this file for its
// `generateSeed` export would trigger a real fetch + `process.exitCode` side
// effect (same guard as tooling/payload-budget.ts).
const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  void main();
}
