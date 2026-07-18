import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { parseSnapshot, type ContentSnapshot } from '@wordfall/content-schema';
import { IdbSnapshotStore } from '../src/idb-snapshot-store';
import { IdbKeyValue } from '../src/idb-key-value';

/** Builds a small, schema-valid ContentSnapshot for round-trip fixtures. */
function buildSnapshot(contentVersion: number): ContentSnapshot {
  const raw = {
    schemaVersion: '1.0',
    contentVersion,
    publishedAt: '2026-01-01T00:00:00Z',
    config: { maxWrong: 6 },
    categories: [
      { id: 'cat-a', name: 'Category A', emoji: '🔵', color: '#123456', order: 1, enabled: true, locale: 'en' },
    ],
    words: [
      { id: 'word-a', categoryId: 'cat-a', text: 'SAMPLE WORD', hint: '', difficulty: 'easy', enabled: true },
    ],
  };
  const parsed = parseSnapshot(raw);
  if (!parsed) {
    throw new Error('test fixture failed to parse against the content schema');
  }
  return parsed;
}

const originalIndexedDB = globalThis.indexedDB;

describe('IdbKeyValue default construction (regression)', () => {
  beforeEach(() => {
    // A brand-new, empty IndexedDB implementation for this test only:
    // reusing the shared fake-indexeddb singleton (as the other test files
    // do) would let an earlier test's already-created "wordfall-content" /
    // "wordfall-key-value" databases mask the very bug this test guards
    // against — both classes' default constructors need to genuinely see
    // "this database doesn't exist yet" to exercise the real
    // `onupgradeneeded` path.
    globalThis.indexedDB = new IDBFactory();
  });

  afterEach(() => {
    globalThis.indexedDB = originalIndexedDB;
  });

  it('default-constructed IdbSnapshotStore and IdbKeyValue both work when created together', async () => {
    // Both classes use a zero-arg default constructor in production code
    // (apps don't inject a `UseStore`). idb-keyval's `createStore` opens its
    // database with `indexedDB.open(dbName)` and only creates the object
    // store in `onupgradeneeded`, which fires once per *database name*. If
    // these two classes' default databases ever collided (as they did
    // before IdbKeyValue got its own `wordfall-key-value` database),
    // whichever store default-constructed second would get no object store,
    // and every read/write on it would reject with `NotFoundError`.
    const snapshotStore = new IdbSnapshotStore();
    const keyValue = new IdbKeyValue();

    const snapshot = buildSnapshot(7);
    await snapshotStore.write('etag-7', snapshot);
    await keyValue.set('some-key', 'some-value');

    await expect(snapshotStore.read()).resolves.toEqual({ etag: 'etag-7', snapshot });
    await expect(keyValue.get('some-key')).resolves.toBe('some-value');
  });

  it('construction order does not matter — IdbKeyValue first, then IdbSnapshotStore', async () => {
    const keyValue = new IdbKeyValue();
    const snapshotStore = new IdbSnapshotStore();

    const snapshot = buildSnapshot(9);
    await keyValue.set('another-key', 'another-value');
    await snapshotStore.write('etag-9', snapshot);

    await expect(keyValue.get('another-key')).resolves.toBe('another-value');
    await expect(snapshotStore.read()).resolves.toEqual({ etag: 'etag-9', snapshot });
  });
});
