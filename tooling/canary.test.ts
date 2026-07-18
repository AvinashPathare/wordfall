import { describe, expect, it } from 'vitest';

import { runCanary } from './canary.ts';

/** Virtual clock: `sleep` advances the same `time` value `now` reads — no real timers involved. */
function makeClock(startAt = 0): { now: () => number; sleep: (ms: number) => Promise<void> } {
  let time = startAt;
  return {
    now: () => time,
    sleep: async (ms: number) => {
      time += ms;
    },
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Captures every version `triggerRollback` was called with (conditional-rollback amendment: D4). */
function makeRollbackSpy(): { triggerRollback: (publishedVersion: number) => Promise<void>; calls: number[] } {
  const calls: number[] = [];
  return {
    triggerRollback: async (publishedVersion: number) => {
      calls.push(publishedVersion);
    },
    calls,
  };
}

describe('runCanary', () => {
  it('happy path: version observable on 2nd poll → ok, elapsedMs from injected clock, rollback called with the published version', async () => {
    const { now, sleep } = makeClock();
    let pollCalls = 0;
    const fetchFn = (async () => {
      pollCalls += 1;
      return pollCalls === 1 ? jsonResponse({ contentVersion: 4 }) : jsonResponse({ contentVersion: 5 });
    }) as typeof fetch;

    const { triggerRollback, calls } = makeRollbackSpy();
    const result = await runCanary({
      baseUrl: 'https://staging.example.com',
      triggerPublish: async () => 5,
      triggerRollback,
      fetchFn,
      now,
      sleep,
      timeoutMs: 60_000,
      pollIntervalMs: 10_000,
    });

    expect(result).toEqual({ ok: true, elapsedMs: 10_000, observedVersion: 5 });
    expect(pollCalls).toBe(2);
    expect(calls).toEqual([5]);
  });

  it('propagation slower than timeoutMs → ok:false, rollback still called with the published version', async () => {
    const { now, sleep } = makeClock();
    let pollCalls = 0;
    const fetchFn = (async () => {
      pollCalls += 1;
      return jsonResponse({ contentVersion: 1 });
    }) as typeof fetch;

    const { triggerRollback, calls } = makeRollbackSpy();
    const result = await runCanary({
      baseUrl: 'https://staging.example.com',
      triggerPublish: async () => 5,
      triggerRollback,
      fetchFn,
      now,
      sleep,
      timeoutMs: 30_000,
      pollIntervalMs: 10_000,
    });

    expect(result.ok).toBe(false);
    expect(result.elapsedMs).toBe(30_000);
    expect(result.observedVersion).toBe(1);
    expect(pollCalls).toBe(3);
    expect(calls).toEqual([5]);
  });

  it('publish trigger throws → ok:false, rollback attempted with -1 (no version was ever published), never rejects', async () => {
    const { now, sleep } = makeClock();
    let pollCalls = 0;
    const fetchFn = (async () => {
      pollCalls += 1;
      return jsonResponse({ contentVersion: 1 });
    }) as typeof fetch;

    const { triggerRollback, calls } = makeRollbackSpy();
    const result = await runCanary({
      baseUrl: 'https://staging.example.com',
      triggerPublish: async () => {
        throw new Error('publish route unreachable');
      },
      triggerRollback,
      fetchFn,
      now,
      sleep,
      timeoutMs: 60_000,
      pollIntervalMs: 10_000,
    });

    expect(result.ok).toBe(false);
    expect(result.elapsedMs).toBe(0);
    expect(result.observedVersion).toBeNull();
    expect(pollCalls).toBe(0);
    expect(calls).toEqual([-1]);
  });

  it('poll fetch that throws is retried until timeout, not fatal, rollback still called with the published version', async () => {
    const { now, sleep } = makeClock();
    let fetchCalls = 0;
    const fetchFn = (async () => {
      fetchCalls += 1;
      throw new Error('ECONNRESET');
    }) as typeof fetch;

    const { triggerRollback, calls } = makeRollbackSpy();
    const result = await runCanary({
      baseUrl: 'https://staging.example.com',
      triggerPublish: async () => 5,
      triggerRollback,
      fetchFn,
      now,
      sleep,
      timeoutMs: 30_000,
      pollIntervalMs: 10_000,
    });

    expect(result.ok).toBe(false);
    expect(result.elapsedMs).toBe(30_000);
    expect(result.observedVersion).toBeNull();
    expect(fetchCalls).toBe(3);
    expect(calls).toEqual([5]);
  });

  it('never rejects even when rollback itself throws', async () => {
    const { now, sleep } = makeClock();
    const fetchFn = (async () => jsonResponse({ contentVersion: 5 })) as typeof fetch;

    await expect(
      runCanary({
        baseUrl: 'https://staging.example.com',
        triggerPublish: async () => 5,
        triggerRollback: async (publishedVersion: number) => {
          expect(publishedVersion).toBe(5);
          throw new Error('rollback route unreachable');
        },
        fetchFn,
        now,
        sleep,
        timeoutMs: 60_000,
        pollIntervalMs: 10_000,
      }),
    ).resolves.toMatchObject({ ok: true });
  });
});
