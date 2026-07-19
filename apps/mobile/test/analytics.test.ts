import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { KeyValue } from '@wordfall/analytics';

const mockRandomUUID = jest.fn(() => 'expo-crypto-uuid');
jest.mock('expo-crypto', () => ({ randomUUID: () => mockRandomUUID() }));

// Wraps (doesn't replace) the real `createPostHogTransport` so this suite can
// inspect exactly what options apps/mobile's composition root passes it,
// while every OTHER behavior (the no-op contract, the actual queue/
// install-id/fetch flow) stays real. Deliberately not re-testing that
// behavior here — it's already fully covered by
// packages/analytics/test/transport-posthog.test.ts; this suite only proves
// the WIRING (env-var gating, storage/host/isOnline/generateId plumbing).
const mockCreatePostHogTransport = jest.fn();
jest.mock('@wordfall/analytics', () => {
  const actual = jest.requireActual('@wordfall/analytics') as Record<string, unknown>;
  return {
    ...actual,
    createPostHogTransport: (...args: unknown[]) => {
      mockCreatePostHogTransport(...args);
      return (actual.createPostHogTransport as (...a: unknown[]) => unknown)(...args);
    },
  };
});

import { createAnalytics, NoopAnalytics } from '../src/lib/analytics';

function fakeStorage(): KeyValue {
  const entries = new Map<string, string>();
  return {
    get: async (key) => entries.get(key),
    set: async (key, value) => {
      entries.set(key, value);
    },
    delete: async (key) => {
      entries.delete(key);
    },
  };
}

/**
 * `createAnalytics` (M3-8 wiring): constructs the real PostHog transport
 * behind `EXPO_PUBLIC_POSTHOG_KEY`, otherwise returns the pre-existing
 * `NoopAnalytics` unchanged — see `src/lib/analytics.ts`'s own doc comment
 * for the full rationale (host default, `isOnline` choice, and especially
 * the Hermes `crypto.randomUUID` landmine `generateId` exists to close).
 */
describe('createAnalytics (M3-8 wiring)', () => {
  const originalKey = process.env.EXPO_PUBLIC_POSTHOG_KEY;
  const originalHost = process.env.EXPO_PUBLIC_POSTHOG_HOST;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.EXPO_PUBLIC_POSTHOG_KEY;
    } else {
      process.env.EXPO_PUBLIC_POSTHOG_KEY = originalKey;
    }
    if (originalHost === undefined) {
      delete process.env.EXPO_PUBLIC_POSTHOG_HOST;
    } else {
      process.env.EXPO_PUBLIC_POSTHOG_HOST = originalHost;
    }
    mockCreatePostHogTransport.mockClear();
    mockRandomUUID.mockClear();
  });

  it('returns the existing NoopAnalytics when EXPO_PUBLIC_POSTHOG_KEY is unset — no behavior change for dev/CI/store builds without the key', () => {
    delete process.env.EXPO_PUBLIC_POSTHOG_KEY;

    const analytics = createAnalytics(fakeStorage());

    expect(analytics).toBeInstanceOf(NoopAnalytics);
    expect(mockCreatePostHogTransport).not.toHaveBeenCalled();
  });

  it('constructs the real PostHog transport (not the no-op) when EXPO_PUBLIC_POSTHOG_KEY is set', () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test_key';

    const analytics = createAnalytics(fakeStorage());

    expect(analytics).not.toBeInstanceOf(NoopAnalytics);
    expect(mockCreatePostHogTransport).toHaveBeenCalledTimes(1);
  });

  it('defaults the host to the documented PostHog cloud host when EXPO_PUBLIC_POSTHOG_HOST is unset', () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test_key';
    delete process.env.EXPO_PUBLIC_POSTHOG_HOST;

    createAnalytics(fakeStorage());

    const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { host: string };
    expect(options.host).toBe('https://us.i.posthog.com');
  });

  it('reads a custom host from EXPO_PUBLIC_POSTHOG_HOST when set', () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test_key';
    process.env.EXPO_PUBLIC_POSTHOG_HOST = 'https://eu.i.posthog.com';

    createAnalytics(fakeStorage());

    const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { host: string };
    expect(options.host).toBe('https://eu.i.posthog.com');
  });

  // M3-8 mandatory duty (M3-5 review, the Hermes `crypto.randomUUID`
  // landmine): prove the wiring passes a DEFINED generator through to
  // `createPostHogTransport`, sourced from expo-crypto — not the default
  // `crypto.randomUUID` Hermes very likely doesn't implement. A jest suite
  // runs on Node, not Hermes, so this can't (and doesn't claim to) prove
  // what Hermes itself provides at runtime — only that this composition
  // root never relies on it, because it always injects a real,
  // natively-backed generator instead.
  it('passes a generateId wired to expo-crypto Crypto.randomUUID(), not the default crypto.randomUUID', () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test_key';

    createAnalytics(fakeStorage());

    const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { generateId?: () => string };
    expect(typeof options.generateId).toBe('function');

    const id = options.generateId?.();

    expect(id).toBe('expo-crypto-uuid');
    expect(mockRandomUUID).toHaveBeenCalledTimes(1);
  });

  it('uses isOnline: () => true (no new connectivity dependency — see the module doc comment)', () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test_key';

    createAnalytics(fakeStorage());

    const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { isOnline: () => boolean };
    expect(options.isOnline()).toBe(true);
  });

  it("passes the given storage through unchanged (the composition root's existing MmkvKeyValue instance, per the shared-store convention)", () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test_key';
    const storage = fakeStorage();

    createAnalytics(storage);

    const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { storage: unknown };
    expect(options.storage).toBe(storage);
  });
});
