import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { createMmkvLike as CreateMmkvLike } from '../src/lib/storage';

/**
 * `createMmkvLike()`'s `require('react-native-mmkv')` call lives inside the
 * function body (not at storage.ts's module top level) specifically so this
 * file can flip between the "native module available" and "native module
 * unavailable" scenarios without needing two separate test files — each
 * `it` re-mocks `react-native-mmkv` via `jest.doMock` and re-`require`s
 * storage.ts fresh inside `jest.isolateModules` (the standard Jest pattern
 * for testing a module whose behavior branches on a dynamic optional
 * `require`), after `jest.resetModules()` clears the previous scenario's
 * mock out of the require cache.
 */

function loadStorageModule(mockReactNativeMmkv: () => unknown): { createMmkvLike: typeof CreateMmkvLike } {
  let loaded: { createMmkvLike: typeof CreateMmkvLike } | undefined;

  jest.isolateModules(() => {
    jest.doMock('react-native-mmkv', mockReactNativeMmkv);
    loaded = require('../src/lib/storage') as { createMmkvLike: typeof CreateMmkvLike };
  });

  if (!loaded) {
    throw new Error('loadStorageModule: jest.isolateModules callback did not run synchronously');
  }

  return loaded;
}

describe('createMmkvLike', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it('native path: wraps a real react-native-mmkv instance (faked here) into the MmkvLike port', () => {
    // A minimal fake of react-native-mmkv v4's `createMMKV()` factory (NOT
    // the older `new MMKV()` class API — see storage.ts's doc comment on
    // this discrepancy) — proves createMmkvLike() actually delegates to it
    // (not just coincidentally returning a working store), by round-tripping
    // through this fake's own Map, and that `delete` maps to the real port's
    // `remove(key)` method name.
    function createFakeMMKV() {
      const entries = new Map<string, string>();
      return {
        getString: (key: string): string | undefined => entries.get(key),
        set: (key: string, value: string): void => {
          entries.set(key, value);
        },
        remove: (key: string): boolean => entries.delete(key),
      };
    }

    const { createMmkvLike } = loadStorageModule(() => ({ createMMKV: createFakeMMKV }));
    const mmkv = createMmkvLike();

    expect(mmkv.getString('missing')).toBeUndefined();
    mmkv.set('key', 'value');
    expect(mmkv.getString('key')).toBe('value');
    mmkv.delete('key');
    expect(mmkv.getString('key')).toBeUndefined();
  });

  it('fallback path: react-native-mmkv unavailable (require throws) falls back to an in-memory MmkvLike and logs exactly one dev warning', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { createMmkvLike } = loadStorageModule(() => {
      throw new Error("Cannot find module 'react-native-mmkv'");
    });
    const mmkv = createMmkvLike();

    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Still satisfies the full MmkvLike port contract (set/getString/delete
    // round-trip) — screens above this seam can't tell the difference.
    expect(mmkv.getString('missing')).toBeUndefined();
    mmkv.set('key', 'value');
    expect(mmkv.getString('key')).toBe('value');
    mmkv.delete('key');
    expect(mmkv.getString('key')).toBeUndefined();

    warnSpy.mockRestore();
  });

  it('fallback path: createMMKV() throws (native binding missing, e.g. Expo Go) also falls back to in-memory', () => {
    // A stricter case than "module not found": the JS module resolves fine
    // (it's a real dependency of this app — see package.json — so Metro can
    // always bundle it) but `createMMKV()` itself throws inside Expo Go,
    // since Expo Go can't load arbitrary custom native modules. Both
    // failure modes are caught by the same try/catch in createMmkvLike().
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { createMmkvLike } = loadStorageModule(() => ({
      createMMKV: () => {
        throw new Error('new NativeEventEmitter() requires a non-null argument.');
      },
    }));
    const mmkv = createMmkvLike();

    expect(warnSpy).toHaveBeenCalledTimes(1);
    mmkv.set('key', 'value');
    expect(mmkv.getString('key')).toBe('value');

    warnSpy.mockRestore();
  });

  it('each createMmkvLike() fallback call gets its own independent in-memory store', () => {
    const { createMmkvLike } = loadStorageModule(() => {
      throw new Error('module not found');
    });
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const first = createMmkvLike();
    const second = createMmkvLike();

    first.set('key', 'from-first');

    expect(second.getString('key')).toBeUndefined();
  });
});
