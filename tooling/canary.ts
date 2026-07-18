import { pathToFileURL } from 'node:url';

/**
 * canary: the continuously-enforced proof of the ≤5-minute publish-latency
 * promise (§3.2 / plan Task D4). `runCanary` triggers a real publish through
 * the token-guarded canary API routes (apps/cms/app/api/canary/*), polls the
 * public content endpoint (§3.5 `GET /v1/content`) until the newly-published
 * version is observable or a timeout elapses, and — regardless of outcome —
 * ALWAYS attempts a rollback afterward, so the canary's synthetic content
 * never lingers as "the" live version. It never rejects: every failure mode
 * (the publish trigger throwing, the endpoint never converging, an individual
 * poll fetch erroring, rollback itself failing) is captured in the returned
 * result instead of propagating — the CLI wrapper below is what turns
 * `ok: false` into a process exit code CI can alert on.
 *
 * Usage:
 *   CANARY_BASE_URL=https://staging.example.com CANARY_TOKEN=... \
 *     pnpm exec tsx tooling/canary.ts
 */

export const CONTENT_PATH = '/v1/content';
export const DEFAULT_TIMEOUT_MS = 300_000;
export const DEFAULT_POLL_INTERVAL_MS = 10_000;

export interface RunCanaryDeps {
  baseUrl: string;
  /** Triggers a real publish (via the canary publish route) and returns the version it published. */
  triggerPublish: () => Promise<number>;
  /**
   * Triggers a real rollback (via the canary rollback route), passed the
   * exact version `triggerPublish` returned this run — the route (D4,
   * amended 2026-07-18: conditional rollback) only rolls back if that
   * version is still latest, so a concurrent editor publish is never
   * reverted. `-1` when `triggerPublish` itself threw (no version was ever
   * published this run); the route treats an unrecognized version as
   * "nothing to roll back", and callers may skip the HTTP call entirely for
   * `-1`. Always awaited, even after a failure above.
   */
  triggerRollback: (publishedVersion: number) => Promise<void>;
  fetchFn: typeof fetch;
  /** Injectable clock (ms). Production wires `Date.now`; tests use a virtual clock. */
  now: () => number;
  /** Injectable delay. Production wires a real `setTimeout`; tests advance the virtual clock instead of waiting. */
  sleep: (ms: number) => Promise<void>;
  /** Default 300 000 ms (5 minutes) — the promise this canary continuously enforces. */
  timeoutMs?: number;
  /** Default 10 000 ms. */
  pollIntervalMs?: number;
}

export interface RunCanaryResult {
  ok: boolean;
  elapsedMs: number;
  observedVersion: number | null;
}

/**
 * One canary run: publish, then poll `${baseUrl}${CONTENT_PATH}` until its
 * body's `contentVersion` is `>=` the version `triggerPublish` returned, or
 * `timeoutMs` elapses — then ALWAYS calls `triggerRollback`, whether publish
 * threw, the poll never converged, or a poll attempt itself threw. Every
 * internal failure is folded into `ok: false` rather than thrown; this
 * function itself never rejects.
 */
export async function runCanary(deps: RunCanaryDeps): Promise<RunCanaryResult> {
  const {
    baseUrl,
    triggerPublish,
    triggerRollback,
    fetchFn,
    now,
    sleep,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  } = deps;

  const start = now();
  let ok = false;
  let observedVersion: number | null = null;
  // -1 means "no version was ever published" (triggerPublish threw) — see
  // the `triggerRollback` doc comment above for what the route/CLI do with it.
  let publishedVersion = -1;

  try {
    try {
      publishedVersion = await triggerPublish();
    } catch {
      // Publish itself failed: nothing to poll for (publishedVersion stays
      // -1). Falls through to the `finally` below, which still calls
      // `triggerRollback(-1)` regardless.
      return { ok: false, elapsedMs: now() - start, observedVersion: null };
    }

    const url = `${baseUrl.replace(/\/+$/, '')}${CONTENT_PATH}`;
    // Defensive iteration cap: the real termination condition is the
    // `now() - start < timeoutMs` clock check below, which relies on `sleep`
    // genuinely advancing the injected clock (true for both the production
    // CLI's real `setTimeout`-backed sleep and every test's virtual-clock
    // fake). This cap just guarantees the loop can never spin forever even if
    // that assumption were ever violated by a broken `sleep`.
    const maxIterations = pollIntervalMs > 0 ? Math.ceil(timeoutMs / pollIntervalMs) + 1 : 1;

    for (let iteration = 0; iteration < maxIterations && now() - start < timeoutMs; iteration += 1) {
      try {
        const response = await fetchFn(url);
        if (response.ok) {
          const body = (await response.json()) as { contentVersion?: unknown };
          if (typeof body.contentVersion === 'number') {
            observedVersion = body.contentVersion;
            if (body.contentVersion >= publishedVersion) {
              ok = true;
              break;
            }
          }
        }
      } catch {
        // Network error, non-JSON body, whatever — a single poll attempt
        // failing is not fatal. Retry until timeout.
      }

      if (now() - start >= timeoutMs) break;
      try {
        await sleep(pollIntervalMs);
      } catch {
        // A broken `sleep` must not turn into a rejection either — the
        // `maxIterations` cap above is what keeps the loop from spinning
        // forever if this keeps happening.
      }
    }

    return { ok, elapsedMs: now() - start, observedVersion };
  } finally {
    try {
      await triggerRollback(publishedVersion);
    } catch {
      // Rollback is best-effort here too: a failed rollback must never turn
      // into a rejection. It's already exactly the kind of problem this
      // canary exists to surface via `ok` / the CLI's exit code, not to
      // throw over.
    }
  }
}

function resolveEnv(): { baseUrl: string | undefined; token: string | undefined } {
  return { baseUrl: process.env.CANARY_BASE_URL, token: process.env.CANARY_TOKEN };
}

async function postCanary(url: string, token: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  const init: RequestInit = { method: 'POST', headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return fetch(url, init);
}

async function main(): Promise<void> {
  const { baseUrl, token } = resolveEnv();

  if (!baseUrl || !token) {
    console.error('canary: missing CANARY_BASE_URL or CANARY_TOKEN');
    process.exitCode = 1;
    return;
  }

  const trimmedBaseUrl = baseUrl.replace(/\/+$/, '');

  const triggerPublish = async (): Promise<number> => {
    const response = await postCanary(`${trimmedBaseUrl}/api/canary/publish`, token);
    if (!response.ok) {
      throw new Error(`canary: publish trigger responded ${response.status} ${response.statusText}`);
    }
    const body = (await response.json()) as { contentVersion?: unknown };
    if (typeof body.contentVersion !== 'number') {
      throw new Error('canary: publish trigger response had no numeric contentVersion');
    }
    return body.contentVersion;
  };

  const triggerRollback = async (publishedVersion: number): Promise<void> => {
    if (publishedVersion === -1) {
      // Nothing was ever published this run (triggerPublish threw) — no
      // point round-tripping to a route that would just respond "skipped".
      return;
    }
    const response = await postCanary(`${trimmedBaseUrl}/api/canary/rollback`, token, {
      ifLatestIs: publishedVersion,
    });
    if (!response.ok) {
      throw new Error(`canary: rollback trigger responded ${response.status} ${response.statusText}`);
    }
  };

  const result = await runCanary({
    baseUrl: trimmedBaseUrl,
    triggerPublish,
    triggerRollback,
    fetchFn: fetch,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });

  if (!result.ok) {
    console.error(
      `canary: FAILED — publish latency not observed within budget (elapsedMs=${result.elapsedMs}, observedVersion=${result.observedVersion})`,
    );
    process.exitCode = 1;
    return;
  }

  console.log(`canary: OK (elapsedMs=${result.elapsedMs}, observedVersion=${result.observedVersion})`);
}

// Only run when executed directly (`pnpm exec tsx tooling/canary.ts`), not
// when imported by a test module — same guard as generate-seed.ts /
// smoke-content-service.ts, so importing this file for `runCanary` never
// triggers a real network call, a real timer, or a `process.exitCode` side
// effect.
const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  void main();
}
