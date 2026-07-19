import { describe, expect, it, vi } from 'vitest';
import type { AnalyticsEvent } from '../src/events';
import { PersistentQueue, QUEUE_CAP, QUEUE_CURSOR_STORAGE_KEY, QUEUE_STORAGE_KEY } from '../src/queue';
import { MemoryKeyValue } from './support/memory-key-value';

function categoryOpen(categoryId: string): AnalyticsEvent {
  return { name: 'category_open', categoryId };
}

describe('PersistentQueue', () => {
  it('does nothing when flushed empty', async () => {
    const queue = new PersistentQueue(new MemoryKeyValue());
    const send = vi.fn(async () => true);

    await queue.flush(send);

    expect(send).not.toHaveBeenCalled();
  });

  it('delivers enqueued events in order when every send succeeds', async () => {
    const queue = new PersistentQueue(new MemoryKeyValue());
    const delivered: AnalyticsEvent[] = [];
    const send = vi.fn(async (event: AnalyticsEvent) => {
      delivered.push(event);
      return true;
    });

    await queue.enqueue(categoryOpen('a'));
    await queue.enqueue(categoryOpen('b'));
    await queue.enqueue(categoryOpen('c'));
    await queue.flush(send);

    expect(delivered).toEqual([categoryOpen('a'), categoryOpen('b'), categoryOpen('c')]);
  });

  it('stops at the first failed send and leaves the rest queued', async () => {
    const queue = new PersistentQueue(new MemoryKeyValue());
    const delivered: AnalyticsEvent[] = [];
    const send = vi.fn(async (event: AnalyticsEvent) => {
      if (event.name === 'category_open' && event.categoryId === 'b') return false;
      delivered.push(event);
      return true;
    });

    await queue.enqueue(categoryOpen('a'));
    await queue.enqueue(categoryOpen('b'));
    await queue.enqueue(categoryOpen('c'));
    await queue.flush(send);

    // 'a' delivered, 'b' failed so the loop stopped before ever attempting 'c'.
    expect(delivered).toEqual([categoryOpen('a')]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('resumes from the persisted cursor on the next flush instead of resending', async () => {
    const queue = new PersistentQueue(new MemoryKeyValue());
    const attempts: AnalyticsEvent[] = [];
    let failNext = true;
    const send = vi.fn(async (event: AnalyticsEvent) => {
      attempts.push(event);
      if (failNext) {
        failNext = false;
        return false;
      }
      return true;
    });

    await queue.enqueue(categoryOpen('a'));
    await queue.enqueue(categoryOpen('b'));
    await queue.flush(send); // 'a' fails, stops before 'b'
    await queue.flush(send); // 'a' retried and now succeeds, then 'b' succeeds

    expect(attempts).toEqual([categoryOpen('a'), categoryOpen('a'), categoryOpen('b')]);
  });

  it('caps the pending buffer, dropping the oldest events beyond QUEUE_CAP', async () => {
    const queue = new PersistentQueue(new MemoryKeyValue());
    for (let i = 0; i < QUEUE_CAP + 5; i++) {
      await queue.enqueue(categoryOpen(String(i)));
    }

    const delivered: string[] = [];
    await queue.flush(async (event) => {
      if (event.name === 'category_open') delivered.push(event.categoryId);
      return true;
    });

    expect(delivered).toHaveLength(QUEUE_CAP);
    // The oldest 5 (ids "0".."4") were dropped; the buffer keeps the most recent QUEUE_CAP.
    expect(delivered[0]).toBe('5');
    expect(delivered[delivered.length - 1]).toBe(String(QUEUE_CAP + 4));
  });

  it('persists queue state so a new instance over the same storage resumes at the same cursor', async () => {
    const storage = new MemoryKeyValue();
    const first = new PersistentQueue(storage);
    await first.enqueue(categoryOpen('a'));
    await first.enqueue(categoryOpen('b'));
    // 'a' succeeds and its cursor advance is persisted; 'b' fails, so the flush stops.
    await first.flush(async (event) => event.name === 'category_open' && event.categoryId === 'a');

    const second = new PersistentQueue(storage);
    const delivered: string[] = [];
    await second.flush(async (event) => {
      if (event.name === 'category_open') delivered.push(event.categoryId);
      return true;
    });

    // Only 'b' is delivered by the second instance — 'a' was never resent.
    expect(delivered).toEqual(['b']);
  });

  it('compacts persisted state to empty once every pending event has been delivered', async () => {
    const storage = new MemoryKeyValue();
    const queue = new PersistentQueue(storage);
    await queue.enqueue(categoryOpen('a'));
    await queue.flush(async () => true);

    expect(await storage.get(QUEUE_STORAGE_KEY)).toBe('[]');
    expect(await storage.get(QUEUE_CURSOR_STORAGE_KEY)).toBe('0');
  });
});
