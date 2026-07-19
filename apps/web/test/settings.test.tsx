import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Settings, SettingsStore } from '@wordfall/content-client';
import { ServicesProvider, type Services } from '../src/app/services';
import { Settings as SettingsScreen } from '../src/screens/Settings';
import { buildStubServices } from './fixtures';

const PRIVACY_URL = 'https://wordfall.app/privacy';

function renderSettings(services: Services = buildStubServices()) {
  const router = createMemoryRouter(
    [
      { path: '/settings', element: <SettingsScreen /> },
      { path: '/categories', element: <div data-testid="categories-screen">Categories</div> },
    ],
    { initialEntries: ['/settings'] }
  );

  const utils = render(
    <ServicesProvider services={services}>
      <RouterProvider router={router} />
    </ServicesProvider>
  );

  return { router, services, ...utils };
}

describe('Settings screen', () => {
  afterEach(() => {
    // Mirrors apps/mobile/test/settings.test.tsx's own reset of the shared
    // reduce-motion state after every test — here it's a DOM attribute
    // (src/lib/motion.ts's applyReduceMotionOverride), not a JS observable.
    document.documentElement.removeAttribute('data-reduce-motion');
  });

  describe('hydration', () => {
    it('shows a loading state, then hydrates switch values from SettingsStore.get() on mount', async () => {
      let resolveGet: (value: Settings) => void = () => undefined;
      const deferredGet = new Promise<Settings>((resolve) => {
        resolveGet = resolve;
      });
      const deferredStore: SettingsStore = {
        get: vi.fn(() => deferredGet),
        set: vi.fn(() => Promise.resolve()),
      };
      const services = { ...buildStubServices(), settings: deferredStore };

      renderSettings(services);

      expect(screen.getByText(/loading/i)).toBeInTheDocument();
      expect(screen.queryByRole('switch', { name: 'Sound' })).not.toBeInTheDocument();

      resolveGet({ sound: false, haptics: true, reduceMotionOverride: false });

      await waitFor(() => expect(screen.getByRole('switch', { name: 'Sound' })).toBeInTheDocument());

      expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Sound' })).toHaveAttribute('aria-checked', 'false');
      expect(screen.getByRole('switch', { name: 'Haptics' })).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('switch', { name: 'Reduce motion' })).toHaveAttribute('aria-checked', 'false');
    });
  });

  describe('toggles persist through SettingsStore', () => {
    it('toggling Sound calls settings.set and a fresh read reflects it', async () => {
      const services = buildStubServices();
      const user = userEvent.setup();
      renderSettings(services);

      const soundSwitch = await screen.findByRole('switch', { name: 'Sound' });
      expect(soundSwitch).toHaveAttribute('aria-checked', 'true'); // SettingsStore defaults

      await user.click(soundSwitch);

      await waitFor(async () => expect((await services.settings.get()).sound).toBe(false));
      expect((await services.settings.get()).haptics).toBe(true);
      expect((await services.settings.get()).reduceMotionOverride).toBe(false);
      expect(soundSwitch).toHaveAttribute('aria-checked', 'false');
    });

    it('toggling Reduce motion persists reduceMotionOverride', async () => {
      const services = buildStubServices();
      const user = userEvent.setup();
      renderSettings(services);

      const reduceMotionSwitch = await screen.findByRole('switch', { name: 'Reduce motion' });
      await user.click(reduceMotionSwitch);

      await waitFor(async () => expect((await services.settings.get()).reduceMotionOverride).toBe(true));
    });
  });

  /**
   * M3-4 review fix: this screen branched off before mobile's app/settings.tsx
   * picked up its own M3-1 `.catch`-fallback sweep, so it initially shipped
   * without either `.catch` — a rejected mount-time `get()` left the screen
   * stuck on "Loading settings…" forever, and a rejected `persist()` write
   * left a switch showing a value that was never actually saved. Mirrors
   * apps/mobile/test/settings.test.tsx's ".catch fallback sweep (M3-1 review
   * fix)" describe block, adapted to this app's RTL/vitest idiom.
   */
  describe('.catch fallback sweep (M3-4 review fix)', () => {
    it('a rejected settings.get() falls back to defaults and exits the loading state', async () => {
      const failingStore: SettingsStore = {
        get: vi.fn(() => Promise.reject(new Error('storage unavailable'))),
        set: vi.fn(() => Promise.resolve()),
      };
      const services = { ...buildStubServices(), settings: failingStore };

      renderSettings(services);

      await waitFor(() => expect(screen.getByRole('switch', { name: 'Sound' })).toBeInTheDocument());
      expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Sound' })).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('switch', { name: 'Haptics' })).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('switch', { name: 'Reduce motion' })).toHaveAttribute('aria-checked', 'false');
    });

    it('a rejected persist rolls back the optimistic toggle to its pre-toggle value', async () => {
      const flakyStore: SettingsStore = {
        get: vi.fn(() => Promise.resolve<Settings>({ sound: true, haptics: true, reduceMotionOverride: false })),
        set: vi.fn(() => Promise.reject(new Error('write failed'))),
      };
      const services = { ...buildStubServices(), settings: flakyStore };
      const user = userEvent.setup();

      renderSettings(services);
      const soundSwitch = await screen.findByRole('switch', { name: 'Sound' });
      expect(soundSwitch).toHaveAttribute('aria-checked', 'true');

      await user.click(soundSwitch);

      // The optimistic flip to 'false' rolls back once the rejected write
      // resolves — and the switch re-enables (its own `pending` mark clears
      // in `finally()` regardless of success/failure). Asserting the
      // reverted `aria-checked` value itself, not just "no crash".
      await waitFor(() => expect(soundSwitch).toHaveAttribute('aria-checked', 'true'));
      expect(soundSwitch).toBeEnabled();
    });

    it('a rejected reduceMotionOverride persist reverts the data-reduce-motion attribute along with the switch (M3-4 re-review: attribute and switch must never disagree)', async () => {
      const flakyStore: SettingsStore = {
        get: vi.fn(() => Promise.resolve<Settings>({ sound: true, haptics: true, reduceMotionOverride: true })),
        set: vi.fn(() => Promise.reject(new Error('write failed'))),
      };
      const services = { ...buildStubServices(), settings: flakyStore };
      const user = userEvent.setup();

      renderSettings(services);
      const motionSwitch = await screen.findByRole('switch', { name: 'Reduce motion' });
      await waitFor(() => expect(motionSwitch).toHaveAttribute('aria-checked', 'true'));
      // Mount-seeding applied the persisted 'true' — the dangerous direction
      // is turning it OFF and having the write fail: without the revert, the
      // switch snaps back to "on" while motion actually runs at full speed.
      document.documentElement.setAttribute('data-reduce-motion', 'true');

      await user.click(motionSwitch);

      await waitFor(() => expect(motionSwitch).toHaveAttribute('aria-checked', 'true'));
      expect(document.documentElement.getAttribute('data-reduce-motion')).toBe('true');
    });
  });

  describe('Reduce motion override — immediate DOM attribute + persisted store', () => {
    it("sets data-reduce-motion='true' on <html> SYNCHRONOUSLY, ahead of the async persist resolving", async () => {
      let resolveSet: () => void = () => undefined;
      const deferredSet = new Promise<void>((resolve) => {
        resolveSet = resolve;
      });
      const baseServices = buildStubServices();
      const spyingStore: SettingsStore = {
        get: () => baseServices.settings.get(),
        set: vi.fn(() => deferredSet),
      };
      const services = { ...baseServices, settings: spyingStore };
      const user = userEvent.setup();
      renderSettings(services);

      const reduceMotionSwitch = await screen.findByRole('switch', { name: 'Reduce motion' });
      await user.click(reduceMotionSwitch);

      // The persist promise is still pending — set() hasn't resolved — yet
      // the DOM attribute is already flipped, proving it isn't gated on the
      // async store write (unlike mobile's H6, which only propagates after
      // persist succeeds; web's CSS-driven kill switch reacts synchronously
      // per the G6/M3-4 design).
      expect(document.documentElement.getAttribute('data-reduce-motion')).toBe('true');
      expect(spyingStore.set).toHaveBeenCalledWith('reduceMotionOverride', true);

      resolveSet();
      await waitFor(() => expect(reduceMotionSwitch).toHaveAttribute('aria-checked', 'true'));
    });

    it('toggling back off removes the attribute entirely (not just a falsy value)', async () => {
      const services = buildStubServices();
      const user = userEvent.setup();
      renderSettings(services);

      const reduceMotionSwitch = await screen.findByRole('switch', { name: 'Reduce motion' });
      await user.click(reduceMotionSwitch);
      await waitFor(() => expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(true));

      await user.click(reduceMotionSwitch);
      await waitFor(() => expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(false));
    });
  });

  describe('Haptics — platform divergence (F-SET-01)', () => {
    it('is visible but disabled, with an explanatory not-available-on-web note (never hidden)', async () => {
      const services = buildStubServices();
      renderSettings(services);

      const hapticsSwitch = await screen.findByRole('switch', { name: 'Haptics' });
      expect(hapticsSwitch).toBeVisible();
      expect(hapticsSwitch).toBeDisabled();
      expect(screen.getByText(/haptics.*(not|n't).*available.*web/i)).toBeInTheDocument();
    });

    it('clicking the disabled Haptics switch never calls settings.set', async () => {
      const services = buildStubServices();
      const setSpy = vi.spyOn(services.settings, 'set');
      const user = userEvent.setup();
      renderSettings(services);

      const hapticsSwitch = await screen.findByRole('switch', { name: 'Haptics' });
      await user.click(hapticsSwitch);

      expect(setSpy).not.toHaveBeenCalled();
    });
  });

  describe('Reset stats — inline two-tap confirm (no window.confirm)', () => {
    it('first tap reveals an inline confirm step; never calls resetAll by itself', async () => {
      const services = buildStubServices();
      const resetAllSpy = vi.spyOn(services.stats, 'resetAll').mockResolvedValue(undefined);
      const user = userEvent.setup();
      renderSettings(services);

      const resetRow = await screen.findByRole('button', { name: 'Reset stats' });
      await user.click(resetRow);

      expect(resetAllSpy).not.toHaveBeenCalled();
      expect(await screen.findByRole('button', { name: 'Cancel' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
    });

    /**
     * What this actually proves: confirming calls `stats.resetAll()`
     * exactly once, and the screen itself never calls `recent.push` (or any
     * other method on `services.recent`) as a side effect of that
     * confirmation — i.e. this screen's Reset-stats handler doesn't reach
     * into recent-words at all. It does NOT prove `resetAll()` itself
     * leaves recent-words data untouched in storage — this test mocks
     * `stats.resetAll()`, so it never runs the real implementation against
     * a real store.
     *
     * That broader guarantee holds for a structural reason instead, verified
     * by reading (not exercising) `KeyValueStatsStore.resetAll()`
     * (packages/content-client/src/stats-store.ts): it reads its own
     * `stats:`-prefixed index of category ids and deletes only those
     * `stats:`-prefixed keys plus the index key itself — it has no way to
     * reach recent-words' keys, which live under a different prefix. The
     * underlying `KeyValue` port (packages/content-client/src/key-value.ts)
     * only exposes `get`/`set`/`delete` on individual keys — no "clear all"
     * or "list keys" op — so there is no code path by which `resetAll()`
     * could delete anything outside the keys its own index tracks.
     */
    it('confirming (second tap) calls stats.resetAll() exactly once, and the screen never calls services.recent.push as a side effect', async () => {
      const services = buildStubServices();
      const resetAllSpy = vi.spyOn(services.stats, 'resetAll').mockResolvedValue(undefined);
      const recentPushSpy = vi.spyOn(services.recent, 'push');
      const user = userEvent.setup();
      renderSettings(services);

      await user.click(await screen.findByRole('button', { name: 'Reset stats' }));
      await user.click(await screen.findByRole('button', { name: 'Reset' }));

      expect(resetAllSpy).toHaveBeenCalledTimes(1);
      expect(recentPushSpy).not.toHaveBeenCalled();
    });

    it('declining (Cancel) never calls resetAll and collapses back to the plain row', async () => {
      const services = buildStubServices();
      const resetAllSpy = vi.spyOn(services.stats, 'resetAll').mockResolvedValue(undefined);
      const user = userEvent.setup();
      renderSettings(services);

      await user.click(await screen.findByRole('button', { name: 'Reset stats' }));
      await user.click(await screen.findByRole('button', { name: 'Cancel' }));

      expect(resetAllSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
      expect(await screen.findByRole('button', { name: 'Reset stats' })).toBeInTheDocument();
    });
  });

  describe('About section', () => {
    it('shows a Version row', async () => {
      renderSettings();

      expect(await screen.findByText(/version/i)).toBeInTheDocument();
    });

    it('Privacy policy is a real link to the privacy URL (opens in a new tab)', async () => {
      renderSettings();

      const privacyLink = await screen.findByRole('link', { name: 'Privacy policy' });
      expect(privacyLink).toHaveAttribute('href', PRIVACY_URL);
      expect(privacyLink).toHaveAttribute('target', '_blank');
      expect(privacyLink).toHaveAttribute('rel', expect.stringContaining('noreferrer'));
    });

    it('shows a static Licenses note (K2 supplies the real page)', async () => {
      renderSettings();

      expect(await screen.findByText('Licenses')).toBeInTheDocument();
      expect(screen.getByText(/K2/)).toBeInTheDocument();
    });
  });

  describe('Back navigation', () => {
    it('a Back link returns to /categories', async () => {
      const { router } = renderSettings();
      const user = userEvent.setup();

      await user.click(await screen.findByRole('link', { name: /back/i }));

      await waitFor(() => expect(router.state.location.pathname).toBe('/categories'));
    });
  });

  describe('accessibility', () => {
    it('is axe-clean once loaded', async () => {
      const { container } = renderSettings();
      await screen.findByRole('switch', { name: 'Sound' });

      const results = await axe.run(container);
      expect(results.violations).toEqual([]);
    });

    it('is axe-clean with the reset-stats inline confirm open', async () => {
      const user = userEvent.setup();
      const { container } = renderSettings();

      await user.click(await screen.findByRole('button', { name: 'Reset stats' }));
      await screen.findByRole('button', { name: 'Cancel' });

      const results = await axe.run(container);
      expect(results.violations).toEqual([]);
    });
  });

  /**
   * Mirrors apps/mobile/test/settings.test.tsx's "concurrent toggle race
   * (H0 review finding)" test exactly, adapted to web idioms: two
   * `settings.set()` calls firing without awaiting between them must not
   * silently drop one of the two updates (KeyValueSettingsStore.set() is a
   * whole-object read-modify-write). Web's `persist()` chains every
   * `set()` call onto one shared queue for the same reason mobile's H6
   * does — see the doc comment on src/screens/Settings.tsx's `persist`.
   * Uses Sound + Reduce motion (not Haptics, which is disabled on web).
   *
   * Uses raw `fireEvent.click()` (synchronous, one DOM event each), not
   * `userEvent.click()` — mirrors mobile's own test file comment on why it
   * uses raw `fireEvent`: `userEvent` simulates a real pointer via several
   * async-yielding steps (pointerover/down/up, focus, ...) against a single
   * shared document pointer state, so firing two `userEvent.click()` calls
   * without awaiting between them lets their internal steps interleave
   * unpredictably instead of reproducing "two overlapping synchronous
   * click handlers" — confirmed empirically here (it flaked / dropped an
   * update under `userEvent`, passes reliably under `fireEvent`).
   */
  describe('concurrent toggle race (H0 review finding, mirrored from mobile H6)', () => {
    it('rapid double-toggle of two different switches persists BOTH — no lost update', async () => {
      const services = buildStubServices();
      renderSettings(services);

      const soundSwitch = await screen.findByRole('switch', { name: 'Sound' });
      const reduceMotionSwitch = screen.getByRole('switch', { name: 'Reduce motion' });
      expect(soundSwitch).toHaveAttribute('aria-checked', 'true');
      expect(reduceMotionSwitch).toHaveAttribute('aria-checked', 'false');

      // Deliberately not awaited between the two — fires both change
      // handlers before either persist has had a chance to finish, the
      // exact overlap the shared queue exists to serialize.
      fireEvent.click(soundSwitch);
      fireEvent.click(reduceMotionSwitch);

      await waitFor(async () => {
        const persisted = await services.settings.get();
        expect(persisted.sound).toBe(false);
        expect(persisted.reduceMotionOverride).toBe(true);
      });
    });
  });
});
