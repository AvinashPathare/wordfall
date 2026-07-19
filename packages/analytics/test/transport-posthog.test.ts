import { describe, expect, it, vi } from 'vitest';
import type { AnalyticsEvent } from '../src/events';
import { INSTALL_ID_STORAGE_KEY } from '../src/install-id';
import { QUEUE_STORAGE_KEY } from '../src/queue';
import type { FetchInitLike, FetchLike, FetchResponseLike } from '../src/transport-posthog';
import { createPostHogTransport } from '../src/transport-posthog';
import { MemoryKeyValue } from './support/memory-key-value';

const HOST = 'https://posthog.example.com';
const API_KEY = 'phc_test_key';

function ok(): FetchResponseLike {
  return { ok: true, status: 200 };
}

function failing(): FetchResponseLike {
  return { ok: false, status: 500 };
}

function fetchFnReturning(response: () => FetchResponseLike): FetchLike {
  return vi.fn(async () => response());
}

const roundStart: AnalyticsEvent = { name: 'round_start', categoryId: 'animals', wordId: 'w1', difficulty: 'easy' };
const categoryOpen: AnalyticsEvent = { name: 'category_open', categoryId: 'animals' };

describe('createPostHogTransport — no-op path', () => {
  it('is a silent no-op (zero network, zero storage) when constructed without an apiKey', async () => {
    const storage = new MemoryKeyValue();
    const fetchFn = vi.fn<FetchLike>();
    const transport = createPostHogTransport({ apiKey: undefined, host: HOST, fetchFn, storage, isOnline: () => true });

    transport.track(roundStart);
    transport.reset();

    // Give any accidental async work a chance to run before asserting silence.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetchFn).not.toHaveBeenCalled();
    expect(await storage.get(QUEUE_STORAGE_KEY)).toBeUndefined();
    expect(await storage.get(INSTALL_ID_STORAGE_KEY)).toBeUndefined();
  });

  it('is also a no-op when constructed with an empty-string apiKey', async () => {
    const storage = new MemoryKeyValue();
    const fetchFn = vi.fn<FetchLike>();
    const transport = createPostHogTransport({ apiKey: '', host: HOST, fetchFn, storage, isOnline: () => true });

    transport.track(roundStart);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('createPostHogTransport — live transport', () => {
  it('posts the documented {api_key, event, distinct_id, properties} shape to <host>/capture/', async () => {
    const storage = new MemoryKeyValue();
    const fetchFn = fetchFnReturning(ok);
    const transport = createPostHogTransport({ apiKey: API_KEY, host: HOST, fetchFn, storage, isOnline: () => true });

    transport.track(roundStart);

    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));

    const distinctId = await storage.get(INSTALL_ID_STORAGE_KEY);
    expect(distinctId).toBeTruthy();

    const [url, init] = vi.mocked(fetchFn).mock.calls[0] as [string, FetchInitLike];
    expect(url).toBe(`${HOST}/capture/`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body ?? '{}')).toEqual({
      api_key: API_KEY,
      event: 'round_start',
      distinct_id: distinctId,
      properties: { categoryId: 'animals', wordId: 'w1', difficulty: 'easy' },
    });
  });

  it('buffers events while offline and never calls fetchFn', async () => {
    const storage = new MemoryKeyValue();
    const fetchFn = fetchFnReturning(ok);
    const transport = createPostHogTransport({ apiKey: API_KEY, host: HOST, fetchFn, storage, isOnline: () => false });

    transport.track(roundStart);
    transport.track(categoryOpen);

    await vi.waitFor(() => expect(storage.get(QUEUE_STORAGE_KEY)).resolves.not.toBeUndefined());
    // Long enough for any (incorrect) network attempt to have fired.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetchFn).not.toHaveBeenCalled();
    const persisted = JSON.parse((await storage.get(QUEUE_STORAGE_KEY)) ?? '[]') as AnalyticsEvent[];
    expect(persisted).toEqual([roundStart, categoryOpen]);
  });

  it('flushes buffered events in order once connectivity returns', async () => {
    const storage = new MemoryKeyValue();
    const fetchFn = fetchFnReturning(ok);
    let online = false;
    const transport = createPostHogTransport({ apiKey: API_KEY, host: HOST, fetchFn, storage, isOnline: () => online });

    transport.track(roundStart);
    transport.track(categoryOpen);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchFn).not.toHaveBeenCalled();

    online = true;
    const roundEnd: AnalyticsEvent = { name: 'round_end', result: 'won', wrongCount: 0, durationMs: 1200, hintUsed: false };
    transport.track(roundEnd);

    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(3));

    const sentNames = vi.mocked(fetchFn).mock.calls.map(([, init]) => {
      const body = JSON.parse(((init as FetchInitLike).body ?? '{}')) as { event: string };
      return body.event;
    });
    expect(sentNames).toEqual(['round_start', 'category_open', 'round_end']);
  });

  it('stops flushing at the first delivery failure and resumes from the cursor on the next trigger', async () => {
    // Each `track()` call is itself a trigger: while delivery keeps failing,
    // every trigger retries the same head-of-queue event (no internal
    // interval-based retry — only "next trigger", per the queue's contract).
    // This test issues exactly one trigger while failing, so exactly one
    // failed attempt is expected before flipping to success.
    const storage = new MemoryKeyValue();
    let shouldFail = true;
    const fetchFn: FetchLike = vi.fn(async () => (shouldFail ? failing() : ok()));
    const transport = createPostHogTransport({ apiKey: API_KEY, host: HOST, fetchFn, storage, isOnline: () => true });

    transport.track(roundStart);

    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    // Give the (halted) flush a moment to make sure it doesn't retry on its own.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchFn).toHaveBeenCalledTimes(1);

    shouldFail = false;
    transport.track(categoryOpen);

    // The next trigger's drain retries 'round_start' (now succeeding) and
    // then delivers the newly-enqueued 'category_open' in the same pass.
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(3));
    const sentBodies = vi.mocked(fetchFn).mock.calls.map(([, init]) => JSON.parse(((init as FetchInitLike).body ?? '{}')) as { event: string; properties: { categoryId?: string } });
    expect(sentBodies.map((b) => b.event)).toEqual(['round_start', 'round_start', 'category_open']);
    expect(sentBodies[2]?.properties.categoryId).toBe('animals');
  });

  it('a new transport instance over the same storage resumes the queue where the last one left off', async () => {
    const storage = new MemoryKeyValue();
    const first = createPostHogTransport({ apiKey: API_KEY, host: HOST, fetchFn: fetchFnReturning(ok), storage, isOnline: () => false });
    first.track(roundStart);
    first.track(categoryOpen);
    await vi.waitFor(() => expect(storage.get(QUEUE_STORAGE_KEY)).resolves.not.toBeUndefined());

    const fetchFn = fetchFnReturning(ok);
    const second = createPostHogTransport({ apiKey: API_KEY, host: HOST, fetchFn, storage, isOnline: () => true });
    second.track({ name: 'category_open', categoryId: 'sports' });

    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(3));
    const sentEvents = vi.mocked(fetchFn).mock.calls.map(([, init]) => (JSON.parse(((init as FetchInitLike).body ?? '{}')) as { properties: Record<string, unknown> }).properties);
    expect(sentEvents).toEqual([{ categoryId: 'animals', wordId: 'w1', difficulty: 'easy' }, { categoryId: 'animals' }, { categoryId: 'sports' }]);
  });

  it('reset() persists a new install id used as distinct_id for subsequently sent events', async () => {
    const storage = new MemoryKeyValue();
    const fetchFn = fetchFnReturning(ok);
    const transport = createPostHogTransport({ apiKey: API_KEY, host: HOST, fetchFn, storage, isOnline: () => true });

    transport.track(categoryOpen);
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    const firstId = (JSON.parse(((vi.mocked(fetchFn).mock.calls[0]?.[1] as FetchInitLike).body ?? '{}')) as { distinct_id: string }).distinct_id;

    transport.reset();
    transport.track(categoryOpen);
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(2));
    const secondId = (JSON.parse(((vi.mocked(fetchFn).mock.calls[1]?.[1] as FetchInitLike).body ?? '{}')) as { distinct_id: string }).distinct_id;

    expect(secondId).not.toBe(firstId);
  });

  it('threads a custom generateId (M3-8 Hermes fix) through to the persisted install id used as distinct_id', async () => {
    // Doesn't (can't) prove Hermes's actual `crypto.randomUUID` availability —
    // this is a jsdom/Node vitest environment, not Hermes. What it DOES prove
    // is the wiring: `createPostHogTransport` really does pass a caller-
    // supplied generator all the way through to the persisted install id
    // (rather than the default `crypto.randomUUID` silently winning), which
    // is exactly the seam apps/mobile's composition root uses to inject
    // expo-crypto's `Crypto.randomUUID()` instead.
    const storage = new MemoryKeyValue();
    const fetchFn = fetchFnReturning(ok);
    let calls = 0;
    const generateId = () => `injected-${++calls}`;
    const transport = createPostHogTransport({ apiKey: API_KEY, host: HOST, fetchFn, storage, isOnline: () => true, generateId });

    transport.track(roundStart);

    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    const distinctId = await storage.get(INSTALL_ID_STORAGE_KEY);
    expect(distinctId).toBe('injected-1');
    const [, init] = vi.mocked(fetchFn).mock.calls[0] as [string, FetchInitLike];
    expect((JSON.parse(init.body ?? '{}') as { distinct_id: string }).distinct_id).toBe('injected-1');
  });

  it('treats a rejected fetchFn the same as a failed send (queue stays intact for the next trigger)', async () => {
    const storage = new MemoryKeyValue();
    const fetchFn: FetchLike = vi.fn(async () => {
      throw new Error('network down');
    });
    const transport = createPostHogTransport({ apiKey: API_KEY, host: HOST, fetchFn, storage, isOnline: () => true });

    transport.track(roundStart);

    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));

    const persisted = JSON.parse((await storage.get(QUEUE_STORAGE_KEY)) ?? '[]') as AnalyticsEvent[];
    expect(persisted).toEqual([roundStart]);
  });
});
