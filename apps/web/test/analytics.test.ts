import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyValue } from '@wordfall/analytics';

// Wraps (doesn't replace) the real `createPostHogTransport` so this suite
// can inspect exactly what options apps/web's composition root passes it,
// while every OTHER behavior (the no-op contract, the actual queue/
// install-id/fetch flow) stays real. Deliberately not re-testing that
// behavior here — it's already fully covered by
// packages/analytics/test/transport-posthog.test.ts; this suite only proves
// the WIRING (env-var gating, storage/host/isOnline plumbing).
const mockCreatePostHogTransport = vi.fn();
vi.mock('@wordfall/analytics', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@wordfall/analytics');
  return {
    ...actual,
    createPostHogTransport: (...args: unknown[]) => {
      mockCreatePostHogTransport(...args);
      return (actual.createPostHogTransport as (...a: unknown[]) => unknown)(...args);
    },
  };
});

const { createAnalytics, NoopAnalytics } = await import('../src/lib/analytics');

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
 * behind `VITE_POSTHOG_KEY`, otherwise returns the pre-existing
 * `NoopAnalytics` unchanged — see `src/lib/analytics.ts`'s own doc comment
 * for the full rationale (host default, `isOnline`'s `navigator.onLine` +
 * event wiring).
 */
describe('createAnalytics (M3-8 wiring)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    mockCreatePostHogTransport.mockClear();
  });

  it('returns the existing NoopAnalytics when VITE_POSTHOG_KEY is unset — no behavior change for dev/CI builds without the key', () => {
    const analytics = createAnalytics(fakeStorage());

    expect(analytics).toBeInstanceOf(NoopAnalytics);
    expect(mockCreatePostHogTransport).not.toHaveBeenCalled();
  });

  it('constructs the real PostHog transport (not the no-op) when VITE_POSTHOG_KEY is set', () => {
    vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test_key');

    const analytics = createAnalytics(fakeStorage());

    expect(analytics).not.toBeInstanceOf(NoopAnalytics);
    expect(mockCreatePostHogTransport).toHaveBeenCalledTimes(1);
  });

  it('defaults the host to the documented PostHog cloud host when VITE_POSTHOG_HOST is unset', () => {
    vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test_key');

    createAnalytics(fakeStorage());

    const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { host: string };
    expect(options.host).toBe('https://us.i.posthog.com');
  });

  it('reads a custom host from VITE_POSTHOG_HOST when set', () => {
    vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test_key');
    vi.stubEnv('VITE_POSTHOG_HOST', 'https://eu.i.posthog.com');

    createAnalytics(fakeStorage());

    const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { host: string };
    expect(options.host).toBe('https://eu.i.posthog.com');
  });

  it("passes the given storage through unchanged (the composition root's existing IdbKeyValue instance, per the shared-store convention)", () => {
    vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test_key');
    const storage = fakeStorage();

    createAnalytics(storage);

    const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { storage: unknown };
    expect(options.storage).toBe(storage);
  });

  it('does not override the default generateId — web genuinely has crypto.randomUUID, unlike Hermes on mobile', () => {
    vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test_key');

    createAnalytics(fakeStorage());

    const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { generateId?: unknown };
    expect(options.generateId).toBeUndefined();
  });

  describe('isOnline: navigator.onLine + online/offline events', () => {
    afterEach(() => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    });

    it('reflects navigator.onLine at construction time', () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
      vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test_key');

      createAnalytics(fakeStorage());

      const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { isOnline: () => boolean };
      expect(options.isOnline()).toBe(false);
    });

    it('flips to true when the window "online" event fires', () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
      vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test_key');

      createAnalytics(fakeStorage());
      const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { isOnline: () => boolean };
      expect(options.isOnline()).toBe(false);

      window.dispatchEvent(new Event('online'));

      expect(options.isOnline()).toBe(true);
    });

    it('flips to false when the window "offline" event fires', () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test_key');

      createAnalytics(fakeStorage());
      const options = mockCreatePostHogTransport.mock.calls[0]?.[0] as { isOnline: () => boolean };
      expect(options.isOnline()).toBe(true);

      window.dispatchEvent(new Event('offline'));

      expect(options.isOnline()).toBe(false);
    });
  });
});
