import { describe, expect, it, jest } from '@jest/globals';

/**
 * `app/_layout.tsx`'s composition root does real work at module-evaluation
 * time (Step 3): `parseSnapshot(seedJson)` + the loud throw if it fails,
 * then `buildServices(seed)` constructing the real `ApiContentRepository`/
 * `MmkvSnapshotStore`/`MmkvKeyValue`/`KeyValueSettingsStore` stack over a
 * real `createMmkvLike()`. None of that is exercised by storage.test.ts
 * (tests `createMmkvLike()` directly, standalone), motion.test.ts, or
 * splash.test.tsx (renders `app/index.tsx` under an isolated in-memory
 * router — see its own file comment — never through the real `_layout.tsx`
 * at all). `expo export` (the H1 Metro/pnpm spike, and the `mobile-export`
 * CI job) only proves the module *bundles*, not that it runs without
 * throwing. This is the one place that actually imports `_layout.tsx` and
 * lets its top-level code run.
 */
describe('app/_layout composition root', () => {
  it('module-level wiring (seed parsing + buildServices) does not throw when imported', () => {
    // `createMmkvLike()` hits the same fallback path exercised in
    // storage.test.ts under jest (no real native MMKV binding available in
    // this environment), which logs one dev warning — expected, silenced
    // here rather than asserted on (that behavior is storage.test.ts's job).
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(() => require('../app/_layout')).not.toThrow();

    jest.restoreAllMocks();
  });

  it('exports a default component (the RootLayout function)', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const layoutModule = require('../app/_layout') as { default: unknown };
    expect(typeof layoutModule.default).toBe('function');

    jest.restoreAllMocks();
  });
});
