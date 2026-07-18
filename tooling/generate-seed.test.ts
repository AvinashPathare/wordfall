import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { generateSeed } from './generate-seed.ts';

// The PRD sample payload lives in @wordfall/content-schema's fixtures dir —
// it's the canonical contract fixture (Task C1) and a real snapshot the
// content service could plausibly serve, so it stands in for "the network
// response" without hand-writing content in this tooling package.
const validPayload = JSON.parse(
  readFileSync(path.join(__dirname, '..', 'packages', 'content-schema', 'fixtures', 'valid.json'), 'utf8')
) as unknown;

let tmpDir: string;
let outputPath: string;

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'wordfall-generate-seed-'));
  // Nested path exercises that generateSeed creates the output directory.
  outputPath = path.join(tmpDir, 'seed', 'seed.json');
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('generateSeed', () => {
  it('on a successful fetch, validates the body and writes parsed JSON to outputPath', async () => {
    const fetchFn: typeof fetch = async () => new Response(JSON.stringify(validPayload), { status: 200 });

    const snapshot = await generateSeed({ baseUrl: 'https://content.example.com', fetchFn, outputPath });

    expect(snapshot.contentVersion).toBe((validPayload as { contentVersion: number }).contentVersion);
    expect(existsSync(outputPath)).toBe(true);
    const written = JSON.parse(readFileSync(outputPath, 'utf8'));
    expect(written).toEqual(snapshot);
  });

  it('requests /v1/content under the given base URL', async () => {
    const requestedUrls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify(validPayload), { status: 200 });
    };

    await generateSeed({ baseUrl: 'https://content.example.com', fetchFn, outputPath });

    expect(requestedUrls).toEqual(['https://content.example.com/v1/content']);
  });

  it('joins baseUrl and CONTENT_PATH without a double slash when baseUrl has a trailing slash', async () => {
    const requestedUrls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify(validPayload), { status: 200 });
    };

    await generateSeed({ baseUrl: 'https://content.example.com/', fetchFn, outputPath });

    expect(requestedUrls).toEqual(['https://content.example.com/v1/content']);
  });

  it('when parseSnapshot rejects the body (schema-invalid), throws and writes nothing', async () => {
    const fetchFn: typeof fetch = async () => new Response(JSON.stringify({ not: 'a valid snapshot' }), { status: 200 });

    await expect(generateSeed({ baseUrl: 'https://content.example.com', fetchFn, outputPath })).rejects.toThrow();
    expect(existsSync(outputPath)).toBe(false);
  });

  it('on a network error, fails the build (throws) and writes nothing', async () => {
    const fetchFn: typeof fetch = async () => {
      throw new Error('getaddrinfo ENOTFOUND content.example.com');
    };

    await expect(generateSeed({ baseUrl: 'https://content.example.com', fetchFn, outputPath })).rejects.toThrow();
    expect(existsSync(outputPath)).toBe(false);
  });

  it('on a non-2xx response, fails the build (throws) and writes nothing', async () => {
    const fetchFn: typeof fetch = async () => new Response('Internal Server Error', { status: 500 });

    await expect(generateSeed({ baseUrl: 'https://content.example.com', fetchFn, outputPath })).rejects.toThrow();
    expect(existsSync(outputPath)).toBe(false);
  });
});
