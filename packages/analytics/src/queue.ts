import type { AnalyticsEvent } from './events';
import type { KeyValue } from './key-value';

/** Storage key for the persisted pending-event array (oldest-first JSON array of `AnalyticsEvent`). */
export const QUEUE_STORAGE_KEY = 'analytics:queue:v1';
/** Storage key for the persisted send cursor — the index into the queue array of the next unsent event. */
export const QUEUE_CURSOR_STORAGE_KEY = 'analytics:queue-cursor:v1';
/** Drop-oldest cap: the queue never buffers more than this many pending (unsent) events. */
export const QUEUE_CAP = 500;

interface QueueState {
  events: AnalyticsEvent[];
  cursor: number;
}

async function loadState(storage: KeyValue): Promise<QueueState> {
  const [rawEvents, rawCursor] = await Promise.all([storage.get(QUEUE_STORAGE_KEY), storage.get(QUEUE_CURSOR_STORAGE_KEY)]);
  const events = rawEvents === undefined ? [] : (JSON.parse(rawEvents) as AnalyticsEvent[]);
  const cursor = rawCursor === undefined ? 0 : (JSON.parse(rawCursor) as number);
  return { events, cursor };
}

async function saveState(storage: KeyValue, state: QueueState): Promise<void> {
  await Promise.all([
    storage.set(QUEUE_STORAGE_KEY, JSON.stringify(state.events)),
    storage.set(QUEUE_CURSOR_STORAGE_KEY, JSON.stringify(state.cursor)),
  ]);
}

/**
 * Offline event queue over an injected `KeyValue` port.
 *
 * `enqueue` appends an event, dropping the oldest pending event once the
 * count exceeds `QUEUE_CAP`. `flush` sends pending events, in order, via the
 * given `send` function, persisting the cursor after each success — a crash
 * or restart mid-flush resumes without resending anything the cursor write
 * completed for (the only duplicate window is a send that succeeded but
 * crashed before its cursor persist, which is the accepted at-least-once
 * cost). `flush` stops at the first failed send and leaves the remainder
 * queued; there is no internal retry loop — the caller re-triggers `flush`
 * on the next opportunity (e.g. the next tracked event, or a detected
 * connectivity change).
 */
export class PersistentQueue {
  constructor(private readonly storage: KeyValue) {}

  async enqueue(event: AnalyticsEvent): Promise<void> {
    const state = await loadState(this.storage);
    // Drop the already-sent prefix: once a cursor has advanced past it,
    // those events serve no purpose and would otherwise make the on-disk
    // array (and the cap check below) grow without bound.
    const pending = state.cursor > 0 ? state.events.slice(state.cursor) : state.events;
    let events = [...pending, event];
    if (events.length > QUEUE_CAP) {
      events = events.slice(events.length - QUEUE_CAP);
    }
    await saveState(this.storage, { events, cursor: 0 });
  }

  async flush(send: (event: AnalyticsEvent) => Promise<boolean>): Promise<void> {
    const { events, cursor: startCursor } = await loadState(this.storage);
    let cursor = startCursor;

    while (cursor < events.length) {
      const event = events[cursor];
      if (event === undefined) break;

      const delivered = await send(event);
      if (!delivered) return;

      cursor += 1;
      await saveState(this.storage, { events, cursor });
    }

    if (cursor > 0) {
      // Fully drained: compact back to empty rather than carrying a
      // never-shrinking array plus a growing cursor forever.
      await saveState(this.storage, { events: [], cursor: 0 });
    }
  }
}
