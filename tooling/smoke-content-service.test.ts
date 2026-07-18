import { describe, expect, it } from 'vitest';
import { CONTENT_PATH, runSmoke } from './smoke-content-service.ts';

/** Injected fetch: first call gets `first`, every subsequent call gets `second`. */
function sequencedFetch(first: Response, second: Response): typeof fetch {
  let calls = 0;
  return (async (input: RequestInfo | URL) => {
    calls += 1;
    void input;
    return calls === 1 ? first : second;
  }) as typeof fetch;
}

describe('runSmoke', () => {
  it('passes: 200 + valid ETag + max-age=300, then 304 on If-None-Match replay', async () => {
    const etag = '"v3-abcdef12"';
    const first = new Response('{"contentVersion":3}', {
      status: 200,
      headers: { ETag: etag, 'Cache-Control': 'public, max-age=300', 'Content-Type': 'application/json' },
    });
    const second = new Response(null, { status: 304, headers: { ETag: etag } });

    const result = await runSmoke('https://staging.example.com', sequencedFetch(first, second));

    expect(result).toEqual({ ok: true, failures: [] });
  });

  it('passes: a weak ETag (CDN-recompressed, "W/" prefix) is accepted and echoed back exactly on 304 replay', async () => {
    // Cloudflare (and other CDNs) may rewrite a strong ETag to a weak one
    // when it recompresses the response — the shape assertion must tolerate
    // that, and the replay must echo back exactly what the CDN sent, not a
    // stripped/normalized version of it.
    const weakEtag = 'W/"v3-abcdef12"';
    const first = new Response('{"contentVersion":3}', {
      status: 200,
      headers: { ETag: weakEtag, 'Cache-Control': 'public, max-age=300', 'Content-Type': 'application/json' },
    });
    const second = new Response(null, { status: 304, headers: { ETag: weakEtag } });
    const requestedIfNoneMatch: (string | null)[] = [];
    let calls = 0;
    const fetchFn: typeof fetch = async (_input, init) => {
      calls += 1;
      requestedIfNoneMatch.push((init?.headers as Record<string, string> | undefined)?.['If-None-Match'] ?? null);
      return calls === 1 ? first : second;
    };

    const result = await runSmoke('https://staging.example.com', fetchFn);

    expect(result).toEqual({ ok: true, failures: [] });
    expect(requestedIfNoneMatch[1]).toBe(weakEtag);
  });

  it('joins baseUrl and CONTENT_PATH without a double slash', async () => {
    const etag = '"v1-00000000"';
    const requested: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      requested.push(String(input));
      return requested.length === 1
        ? new Response('{}', { status: 200, headers: { ETag: etag, 'Cache-Control': 'public, max-age=300' } })
        : new Response(null, { status: 304 });
    };

    await runSmoke('https://staging.example.com/', fetchFn);

    expect(requested).toEqual([
      `https://staging.example.com${CONTENT_PATH}`,
      `https://staging.example.com${CONTENT_PATH}`,
    ]);
  });

  it('fails: ETag does not match the required "v<N>-<8 hex>" shape (e.g. missing quotes)', async () => {
    const first = new Response('{}', {
      status: 200,
      // Missing surrounding quotes — a common malformed-proxy failure mode.
      headers: { ETag: 'v3-abcdef12', 'Cache-Control': 'public, max-age=300' },
    });
    const second = new Response(null, { status: 304 });

    const result = await runSmoke('https://staging.example.com', sequencedFetch(first, second));

    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.includes('ETag'))).toBe(true);
  });

  it('fails: replay with If-None-Match does not return 304', async () => {
    const etag = '"v3-abcdef12"';
    const first = new Response('{}', {
      status: 200,
      headers: { ETag: etag, 'Cache-Control': 'public, max-age=300' },
    });
    // CDN/origin mistakenly serves 200 again instead of 304 on replay.
    const second = new Response('{}', { status: 200, headers: { ETag: etag } });

    const result = await runSmoke('https://staging.example.com', sequencedFetch(first, second));

    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.includes('304'))).toBe(true);
  });

  it('fails: non-200 initial response, and collects the Cache-Control failure too', async () => {
    const first = new Response('Internal Server Error', { status: 500 });
    const second = new Response(null, { status: 304 });

    const result = await runSmoke('https://staging.example.com', sequencedFetch(first, second));

    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.includes('200'))).toBe(true);
    expect(result.failures.some((f) => f.includes('Cache-Control'))).toBe(true);
    expect(result.failures.some((f) => f.includes('ETag'))).toBe(true);
  });

  it('fails without throwing on a network error', async () => {
    const fetchFn: typeof fetch = async () => {
      throw new Error('getaddrinfo ENOTFOUND staging.example.com');
    };

    const result = await runSmoke('https://staging.example.com', fetchFn);

    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.includes('network error'))).toBe(true);
  });
});
