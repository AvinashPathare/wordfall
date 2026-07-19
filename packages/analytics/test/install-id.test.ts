import { describe, expect, it } from 'vitest';
import { INSTALL_ID_STORAGE_KEY, KeyValueInstallId } from '../src/install-id';
import { MemoryKeyValue } from './support/memory-key-value';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('KeyValueInstallId', () => {
  it('creates and persists a uuid the first time it is requested', async () => {
    const storage = new MemoryKeyValue();
    const installId = new KeyValueInstallId(storage);

    const id = await installId.get();

    expect(id).toMatch(UUID_PATTERN);
    expect(await storage.get(INSTALL_ID_STORAGE_KEY)).toBe(id);
  });

  it('returns the same id on every subsequent get()', async () => {
    const storage = new MemoryKeyValue();
    const installId = new KeyValueInstallId(storage);

    const first = await installId.get();
    const second = await installId.get();

    expect(second).toBe(first);
  });

  it('a new instance over the same storage returns the already-persisted id', async () => {
    const storage = new MemoryKeyValue();
    const first = await new KeyValueInstallId(storage).get();

    const second = await new KeyValueInstallId(storage).get();

    expect(second).toBe(first);
  });

  it('reset() regenerates and persists a new id', async () => {
    const storage = new MemoryKeyValue();
    const installId = new KeyValueInstallId(storage);
    const original = await installId.get();

    const next = await installId.reset();

    expect(next).toMatch(UUID_PATTERN);
    expect(next).not.toBe(original);
    expect(await installId.get()).toBe(next);
    expect(await storage.get(INSTALL_ID_STORAGE_KEY)).toBe(next);
  });

  it('reset() works even before get() has ever been called', async () => {
    const storage = new MemoryKeyValue();
    const installId = new KeyValueInstallId(storage);

    const id = await installId.reset();

    expect(id).toMatch(UUID_PATTERN);
    expect(await storage.get(INSTALL_ID_STORAGE_KEY)).toBe(id);
  });

  // M3-8 (Hermes `crypto.randomUUID` landmine, M3-5 review): mobile's JS
  // engine (Hermes) very likely does not implement `crypto.randomUUID` — a
  // hardcoded call would throw a TypeError that PostHogTransport's
  // fire-and-forget `.catch()` silently swallows, so mobile analytics would
  // never send a single event with no visible error anywhere.
  // `KeyValueInstallId`'s second constructor argument lets callers inject a
  // different id generator (apps/mobile wires expo-crypto's
  // `Crypto.randomUUID()`); omitting it keeps the default `crypto.randomUUID`
  // — zero behavior change for every existing caller (web, and every test
  // above this one).
  describe('injected generateId', () => {
    it('uses the injected generator instead of crypto.randomUUID when provided', async () => {
      const storage = new MemoryKeyValue();
      let calls = 0;
      const generateId = () => `fixed-id-${++calls}`;
      const installId = new KeyValueInstallId(storage, generateId);

      const id = await installId.get();

      expect(id).toBe('fixed-id-1');
      expect(calls).toBe(1);
    });

    it('does not call the injected generator again on subsequent get() calls', async () => {
      const storage = new MemoryKeyValue();
      const generateId = () => 'fixed-id';
      const installId = new KeyValueInstallId(storage, generateId);

      await installId.get();
      const second = await installId.get();

      expect(second).toBe('fixed-id');
    });

    it('reset() also uses the injected generator', async () => {
      const storage = new MemoryKeyValue();
      const ids = ['first-id', 'second-id'];
      let i = 0;
      const generateId = () => ids[i++] ?? 'overflow';
      const installId = new KeyValueInstallId(storage, generateId);
      await installId.get();

      const next = await installId.reset();

      expect(next).toBe('second-id');
      expect(await storage.get(INSTALL_ID_STORAGE_KEY)).toBe('second-id');
    });
  });
});
