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
});
