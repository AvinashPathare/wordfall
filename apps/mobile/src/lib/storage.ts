import type { MmkvLike } from '@wordfall/content-client';

/**
 * Dual storage adapter (H1 design decision 2 — see
 * docs/superpowers/specs/2026-07-18-mobile-app-design.md): native builds get
 * a real, persisted `react-native-mmkv` instance wrapped to the frozen
 * `MmkvLike` port (see `packages/content-client/src/mmkv-snapshot-store.ts`
 * — the exact shape `MmkvSnapshotStore`/`MmkvKeyValue` are constructed
 * over); Expo Go — which can't load arbitrary custom native modules — falls
 * back to an in-memory `Map`-backed shim satisfying the same port, so the
 * composition root can construct its stores identically either way and
 * every screen above this seam never has to know which one it got.
 *
 * DISCREPANCY vs the plan sketch (source wins, per the H global constraints):
 * the plan describes "`new MMKV()`", which was react-native-mmkv's v2/v3
 * API. The currently-installed v4 (nitro-modules-based) replaced that with a
 * `createMMKV()` factory returning a plain `MMKV`-shaped object, and renamed
 * `delete(key)` to `remove(key)` — read from `react-native-mmkv`'s own
 * `.d.ts` (`lib/specs/MMKV.nitro.d.ts`) rather than the plan sketch.
 *
 * `require('react-native-mmkv')` (not a static top-level `import`)
 * deliberately: it's what lets the try/catch below also catch the *other*
 * failure mode, not just "module not found" — `react-native-mmkv` is a real
 * dependency of this app (see package.json; Metro needs it resolvable to
 * bundle at all — `expo export` would fail outright on an unresolvable
 * static import), so the JS module itself always loads fine, but
 * `createMMKV()` throws at *construction* time inside Expo Go, since Expo Go
 * can't provide the native binding a custom native module needs. Both
 * throw inside this one try block.
 */
export function createMmkvLike(): MmkvLike {
  try {
    const { createMMKV } = require('react-native-mmkv') as typeof import('react-native-mmkv');
    const instance = createMMKV();

    return {
      getString: (key) => instance.getString(key),
      set: (key, value) => instance.set(key, value),
      delete: (key) => {
        instance.remove(key);
      },
    };
  } catch (error) {
    if (__DEV__) {
      console.warn(
        '[storage] react-native-mmkv unavailable — falling back to an in-memory store. ' +
          'This is expected in Expo Go (no custom native modules); data will not persist across restarts.',
        error
      );
    }

    return createInMemoryMmkvLike();
  }
}

/** In-memory `MmkvLike` fallback — a fresh, independent `Map` per call (never a shared module-level singleton). */
function createInMemoryMmkvLike(): MmkvLike {
  const entries = new Map<string, string>();

  return {
    getString: (key) => entries.get(key),
    set: (key, value) => {
      entries.set(key, value);
    },
    delete: (key) => {
      entries.delete(key);
    },
  };
}
