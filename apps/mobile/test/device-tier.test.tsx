import { afterEach, describe, expect, it, jest } from '@jest/globals';

/**
 * `expo-device`'s `Device.totalMemory` is a plain exported `const` (read at
 * import time from the native module, per `expo-device/build/Device.d.ts`),
 * not a function — so it can't be `jest.spyOn()`'d per-test the way an
 * async native method normally would be. `jest.mock('expo-device', ...)`
 * with a per-test-controlled getter is the direct way to control it:
 * `Object.defineProperty` on the mocked module's exports lets each test
 * change the returned value between `jest.resetModules()` + a fresh
 * `require('../src/lib/deviceTier')`, since `isSimplifiedTier()` reads
 * `Device.totalMemory` fresh on every CALL (not memoized at module-load
 * time), so a plain re-assignment between tests (no reset/reimport needed)
 * suffices here.
 */
let mockedTotalMemory: number | null | undefined;

jest.mock('expo-device', () => ({
  get totalMemory() {
    return mockedTotalMemory;
  },
}));

import { isSimplifiedTier } from '../src/lib/deviceTier';

const GB = 1024 ** 3;

describe('isSimplifiedTier', () => {
  afterEach(() => {
    mockedTotalMemory = undefined;
  });

  it('totalMemory < 3GB -> simplified true', () => {
    mockedTotalMemory = 2 * GB;

    expect(isSimplifiedTier()).toBe(true);
  });

  it('totalMemory just under the 3GB boundary -> simplified true', () => {
    mockedTotalMemory = 3 * GB - 1;

    expect(isSimplifiedTier()).toBe(true);
  });

  it('totalMemory >= 3GB -> simplified false (boundary is exclusive on the simplified side)', () => {
    mockedTotalMemory = 3 * GB;

    expect(isSimplifiedTier()).toBe(false);
  });

  it('totalMemory well above 3GB -> simplified false', () => {
    mockedTotalMemory = 8 * GB;

    expect(isSimplifiedTier()).toBe(false);
  });

  it('missing totalMemory (null, per expo-device\'s own "can\'t be determined" contract) -> simplified false', () => {
    mockedTotalMemory = null;

    expect(isSimplifiedTier()).toBe(false);
  });

  it('missing totalMemory (undefined) -> simplified false', () => {
    mockedTotalMemory = undefined;

    expect(isSimplifiedTier()).toBe(false);
  });

  it('explicit override=true wins outright, even over a totalMemory that would otherwise resolve false', () => {
    mockedTotalMemory = 8 * GB; // would resolve false on its own

    expect(isSimplifiedTier(true)).toBe(true);
  });

  it('explicit override=false wins outright, even over a totalMemory that would otherwise resolve true', () => {
    mockedTotalMemory = 1 * GB; // would resolve true on its own

    expect(isSimplifiedTier(false)).toBe(false);
  });
});
