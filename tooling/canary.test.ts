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

describe('runCanary', () => {
  it('happy path: version observable on 2nd poll → ok, elapsedMs from injected clock, rollback called', async () => {
    const { now, sleep } = makeClock();
    let pollCalls = 0;
    const fetchFn = (async () => {
      pollCalls += 1;
      return pollCalls === 1 ? jsonResponse({ contentVersion: 4 }) : jsonResponse({ contentVersion: 5 });
    }) as typeof fetch;

    let rollbackCalls = 0;
    const result = await runCanary({
      baseUrl: 'https://staging.example.com',
      triggerPublish: async () => 5,
      triggerRollback: async () => {
        rollbackCalls += 1;
      },
      fetchFn,
      now,
      sleep,
      timeoutMs: 60_000,
      pollIntervalMs: 10_000,
    });

    expect(result).toEqual({ ok: true, elapsedMs: 10_000, observedVersion: 5 });
    expect(pollCalls).toBe(2);
    expect(rollbackCalls).toBe(1);
  });

  it('propagation slower than timeoutMs → ok:false, rollback still called', async () => {
    const { now, sleep } = makeClock();
    let pollCalls = 0;
    const fetchFn = (async () => {
      pollCalls += 1;
      return jsonResponse({ contentVersion: 1 });
    }) as typeof fetch;

    let rollbackCalls = 0;
    const result = await runCanary({
      baseUrl: 'https://staging.example.com',
      triggerPublish: async () => 5,
      triggerRollback: async () => {
        rollbackCalls += 1;
      },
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
    expect(rollbackCalls).toBe(1);
  });

  it('publish trigger throws → ok:false, rollback attempted, never rejects', async () => {
    const { now, sleep } = makeClock();
    let pollCalls = 0;
    const fetchFn = (async () => {
      pollCalls += 1;
      return jsonResponse({ contentVersion: 1 });
    }) as typeof fetch;

    let rollbackCalls = 0;
    const result = await runCanary({
      baseUrl: 'https://staging.example.com',
      triggerPublish: async () => {
        throw new Error('publish route unreachable');
      },
      triggerRollback: async () => {
        rollbackCalls += 1;
      },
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
    expect(rollbackCalls).toBe(1);
  });

  it('poll fetch that throws is retried until timeout, not fatal', async () => {
    const { now, sleep } = makeClock();
    let fetchCalls = 0;
    const fetchFn = (async () => {
      fetchCalls += 1;
      throw new Error('ECONNRESET');
    }) as typeof fetch;

    let rollbackCalls = 0;
    const result = await runCanary({
      baseUrl: 'https://staging.example.com',
      triggerPublish: async () => 5,
      triggerRollback: async () => {
        rollbackCalls += 1;
      },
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
    expect(rollbackCalls).toBe(1);
  });

  it('never rejects even when rollback itself throws', async () => {
    const { now, sleep } = makeClock();
    const fetchFn = (async () => jsonResponse({ contentVersion: 5 })) as typeof fetch;

    await expect(
      runCanary({
        baseUrl: 'https://staging.example.com',
        triggerPublish: async () => 5,
        triggerRollback: async () => {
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
