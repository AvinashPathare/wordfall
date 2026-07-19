import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { AccessibilityInfo, Alert, Linking, Pressable, Text } from 'react-native';
import { renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { fireEvent, renderHook, userEvent } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import type { Settings, SettingsStore } from '@wordfall/content-client';
import { ServicesProvider, type Services } from '../src/lib/services';
import { setReduceMotionOverride, syncOsReduceMotionForTests, useMotion } from '../src/lib/motion';
import Settings_ from '../app/settings';
import { buildStubServices } from './fixtures';

// jest.mock at top-level, applies for the whole file — expo-constants'
// default export is a plain object whose `expoConfig` property is a
// getter-only accessor under Jest (mutating it directly is silently
// ignored), so this app version test reads through a mocked module rather
// than trying to write to that property post-import.
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '1.0.0' } },
}));

/**
 * Uses `expo-router/testing-library`'s `renderRouter()` — same pattern as
 * `test/splash.test.tsx` and `test/composition-root.test.ts` (see their file
 * comments for the two documented upstream rough edges this also relies on:
 * `renderRouter()`'s return value must be awaited, and it leaves fake timers
 * installed unless `jest.useRealTimers()` is called afterward). The settings
 * screen itself uses `useRouter().back()` for its own Back affordance (a
 * judgment-call addition beyond the brief's literal test list — see the
 * "Back navigation" describe block below and the H6 report), which is why
 * this file needs `renderRouter()`'s real in-memory router rather than a
 * plain `render()`.
 */
async function renderSettings(services: Services) {
  return renderRouter(
    {
      settings: () => (
        <ServicesProvider services={services}>
          <Settings_ />
        </ServicesProvider>
      ),
    },
    { initialUrl: '/settings' }
  );
}

/** Route map with real history, for the one test that exercises the Back button. */
async function renderSettingsWithHistory(services: Services) {
  function Other() {
    const router = useRouter();
    return (
      <Pressable testID="go-settings" onPress={() => router.push('/settings')}>
        <Text>Other screen</Text>
      </Pressable>
    );
  }

  return renderRouter(
    {
      other: Other,
      settings: () => (
        <ServicesProvider services={services}>
          <Settings_ />
        </ServicesProvider>
      ),
    },
    { initialUrl: '/other' }
  );
}

describe('Settings screen', () => {
  afterEach(() => {
    // See test/splash.test.tsx's file comment for why this is needed after
    // every renderRouter() call in this file.
    jest.useRealTimers();
    // The module-level reduceMotionOverride observable (src/lib/motion.ts)
    // is shared app-wide by design (see its file comment) — reset it after
    // every test so one test's toggle never bleeds into the next.
    setReduceMotionOverride(false);
  });

  describe('hydration', () => {
    it('shows a loading state, then hydrates switch values from SettingsStore.get() on mount', async () => {
      let resolveGet: (value: Settings) => void = () => undefined;
      const deferredGet = new Promise<Settings>((resolve) => {
        resolveGet = resolve;
      });
      const deferredStore: SettingsStore = {
        get: jest.fn(() => deferredGet),
        set: jest.fn(() => Promise.resolve()),
      };
      const services = { ...buildStubServices(), settings: deferredStore };

      await renderSettings(services);

      expect(screen.getByText(/loading/i)).toBeOnTheScreen();
      expect(screen.queryByRole('switch', { name: 'Sound' })).not.toBeOnTheScreen();

      resolveGet({ sound: false, haptics: true, reduceMotionOverride: false });

      await waitFor(() => expect(screen.getByRole('switch', { name: 'Sound' })).toBeOnTheScreen());

      expect(screen.queryByText(/loading/i)).not.toBeOnTheScreen();
      expect(screen.getByRole('switch', { name: 'Sound' }).props.value).toBe(false);
      expect(screen.getByRole('switch', { name: 'Haptics' }).props.value).toBe(true);
      expect(screen.getByRole('switch', { name: 'Reduce motion' }).props.value).toBe(false);
    });
  });

  describe('toggles persist through SettingsStore', () => {
    it('toggling Sound calls settings.set and a fresh read reflects it', async () => {
      const services = buildStubServices();
      await renderSettings(services);

      const soundSwitch = await screen.findByRole('switch', { name: 'Sound' });
      expect(soundSwitch.props.value).toBe(true); // SettingsStore defaults

      await fireEvent(soundSwitch, 'change', { nativeEvent: { value: false } });

      await waitFor(async () => expect((await services.settings.get()).sound).toBe(false));
      expect((await services.settings.get()).haptics).toBe(true);
      expect((await services.settings.get()).reduceMotionOverride).toBe(false);
    });

    it('toggling Haptics persists independently of Sound', async () => {
      const services = buildStubServices();
      await renderSettings(services);

      const hapticsSwitch = await screen.findByRole('switch', { name: 'Haptics' });
      await fireEvent(hapticsSwitch, 'change', { nativeEvent: { value: false } });

      await waitFor(async () => expect((await services.settings.get()).haptics).toBe(false));
      expect((await services.settings.get()).sound).toBe(true);
    });

    it('toggling Reduce motion persists reduceMotionOverride', async () => {
      const services = buildStubServices();
      await renderSettings(services);

      const reduceMotionSwitch = await screen.findByRole('switch', { name: 'Reduce motion' });
      await fireEvent(reduceMotionSwitch, 'change', { nativeEvent: { value: true } });

      await waitFor(async () => expect((await services.settings.get()).reduceMotionOverride).toBe(true));
    });
  });

  /**
   * `useMotion()`'s propagation is a module-level observable
   * (`setReduceMotionOverride`/subscription — see src/lib/motion.ts's file
   * comment for the full design rationale), independent of any particular
   * rendered screen. Tested directly here via `renderHook`, mirroring
   * test/motion.test.ts's own structure exactly (that file is H1's and is
   * outside H6's touched-files list, so the override-specific coverage the
   * brief asks for lives here instead) — proving the settings screen's
   * effect on `useMotion()`, not just that `setReduceMotionOverride` was
   * called.
   *
   * **I-1 fix (final review of Workstream H):** `motion.ts`'s OS arm is now
   * resolved once into a module-level cache at real module load, not
   * per-`useMotion()`-instance — a plain `jest.spyOn(AccessibilityInfo,
   * 'isReduceMotionEnabled')` inside an `it()` body (this describe block's
   * original shape) runs too late to influence that already-completed
   * population. Every test below that drives the OS arm now calls
   * `syncOsReduceMotionForTests()` (test/motion.test.ts's own file comment
   * has the full rationale) right after mocking, to deterministically
   * re-sync the shared cache before rendering.
   */
  describe('reduceMotionOverride propagates to useMotion() (OS always wins)', () => {
    afterEach(async () => {
      jest.restoreAllMocks();
      // Restored to the preset's own default (`() => Promise.resolve(false)`)
      // by `restoreAllMocks()` above — re-running the sync step now resets
      // the shared module-level OS cache back to `false` for the next test.
      await syncOsReduceMotionForTests();
    });

    it('override=true zeroes durations even when the OS reduce-motion setting is off', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
      await syncOsReduceMotionForTests();

      setReduceMotionOverride(true);
      const { result } = await renderHook(() => useMotion());

      expect(result.current.reveal).toBe(0);
      expect(result.current.keypress).toBe(0);
      expect(result.current.stroke).toBe(0);
      expect(result.current.overlayDelay).toBe(0);
      expect(result.current.transition).toBe(0);
    });

    it('OS reduce-motion still wins (stays zeroed) even when override=false', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      await syncOsReduceMotionForTests();

      setReduceMotionOverride(false);
      const { result } = await renderHook(() => useMotion());

      expect(result.current.reveal).toBe(0);
    });

    it('override=false and OS off: full motion (override never re-enables what the OS allows, but also never reduces it)', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
      await syncOsReduceMotionForTests();

      setReduceMotionOverride(false);
      const { result } = await renderHook(() => useMotion());

      expect(result.current.reveal).toBeGreaterThan(0);
    });

    it("toggling the settings screen's Reduce motion switch flips a separately-mounted useMotion() instance live", async () => {
      const services = buildStubServices();
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
      await syncOsReduceMotionForTests();

      const { result } = await renderHook(() => useMotion());
      expect(result.current.reveal).toBeGreaterThan(0);

      await renderSettings(services);
      const reduceMotionSwitch = await screen.findByRole('switch', { name: 'Reduce motion' });
      await fireEvent(reduceMotionSwitch, 'change', { nativeEvent: { value: true } });

      await waitFor(() => expect(result.current.reveal).toBe(0));
    });
  });

  describe('Reset stats', () => {
    it('confirming the Alert.alert prompt calls stats.resetAll()', async () => {
      const services = buildStubServices();
      const resetAllSpy = jest.spyOn(services.stats, 'resetAll').mockResolvedValue(undefined);
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
        const confirm = buttons?.find((b) => b.text === 'Reset');
        confirm?.onPress?.();
      });

      await renderSettings(services);
      const user = userEvent.setup();
      const resetRow = await screen.findByRole('button', { name: 'Reset stats' });
      await user.press(resetRow);

      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(resetAllSpy).toHaveBeenCalledTimes(1);

      alertSpy.mockRestore();
    });

    it('declining (Cancel) never calls stats.resetAll()', async () => {
      const services = buildStubServices();
      const resetAllSpy = jest.spyOn(services.stats, 'resetAll').mockResolvedValue(undefined);
      // Simulates the user dismissing without tapping the destructive button.
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

      await renderSettings(services);
      const user = userEvent.setup();
      const resetRow = await screen.findByRole('button', { name: 'Reset stats' });
      await user.press(resetRow);

      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(resetAllSpy).not.toHaveBeenCalled();

      alertSpy.mockRestore();
    });
  });

  describe('About section', () => {
    it('shows the app version read from expo-constants', async () => {
      const services = buildStubServices();
      await renderSettings(services);

      expect(await screen.findByText('1.0.0')).toBeOnTheScreen();
    });

    it('pressing Privacy policy opens the privacy URL via Linking.openURL', async () => {
      const services = buildStubServices();
      const openURLSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);

      await renderSettings(services);
      const user = userEvent.setup();
      const privacyRow = await screen.findByRole('button', { name: 'Privacy policy' });
      await user.press(privacyRow);

      expect(openURLSpy).toHaveBeenCalledWith('https://wordfall.app/privacy');

      openURLSpy.mockRestore();
    });

    it('shows a static Licenses note (K2 supplies the real page)', async () => {
      const services = buildStubServices();
      await renderSettings(services);

      expect(await screen.findByText('Licenses')).toBeOnTheScreen();
      expect(screen.getByText(/K2/)).toBeOnTheScreen();
    });
  });

  describe('accessibility', () => {
    it('every switch row is at least 44pt tall, with accessibilityRole="switch" and a label', async () => {
      const services = buildStubServices();
      await renderSettings(services);

      for (const name of ['Sound', 'Haptics', 'Reduce motion']) {
        const row = await screen.findByTestId(`setting-row-${name === 'Reduce motion' ? 'reduce-motion' : name.toLowerCase()}`);
        const flat = Object.assign({}, ...[row.props.style].flat());
        expect(flat.minHeight).toBeGreaterThanOrEqual(44);

        const control = screen.getByRole('switch', { name });
        expect(control.props.accessibilityLabel ?? name).toBeTruthy();
      }
    });

    it('pressable rows (Reset stats, Privacy policy) are at least 44pt tall with accessibilityRole="button"', async () => {
      const services = buildStubServices();
      await renderSettings(services);

      const resetRow = await screen.findByRole('button', { name: 'Reset stats' });
      const resetFlat = Object.assign({}, ...[resetRow.props.style].flat());
      expect(resetFlat.minHeight).toBeGreaterThanOrEqual(44);

      const privacyRow = screen.getByRole('button', { name: 'Privacy policy' });
      const privacyFlat = Object.assign({}, ...[privacyRow.props.style].flat());
      expect(privacyFlat.minHeight).toBeGreaterThanOrEqual(44);
    });

    it('the Back button is at least 44x44pt with an accessible label', async () => {
      const services = buildStubServices();
      await renderSettings(services);

      const backButton = await screen.findByRole('button', { name: 'Back' });
      const flat = Object.assign({}, ...[backButton.props.style].flat());
      expect(flat.minHeight).toBeGreaterThanOrEqual(44);
      expect(flat.minWidth).toBeGreaterThanOrEqual(44);
    });
  });

  /**
   * Judgment call beyond the brief's literal test list (see the H6 report):
   * with the Stack's global `headerShown: false` (app/_layout.tsx), a
   * Settings screen with no way back would be a dead end once H2 wires its
   * gear icon to `router.push('/settings')`. Added a minimal in-screen Back
   * affordance (`useRouter().back()`, same hook Splash already uses — no
   * `Stack.Screen` header options needed, so no changes to `app/_layout.tsx`
   * or any other route).
   */
  describe('Back navigation', () => {
    it('pressing Back returns to the previous screen (real router history, not just a spy)', async () => {
      const services = buildStubServices();
      await renderSettingsWithHistory(services);

      const user = userEvent.setup();
      await user.press(screen.getByTestId('go-settings'));

      await waitFor(() => expect(screen.getByRole('header', { name: 'Settings' })).toBeOnTheScreen());

      const backButton = screen.getByRole('button', { name: 'Back' });
      await user.press(backButton);

      await waitFor(() => expect(screen.getByText('Other screen')).toBeOnTheScreen());
    });
  });

  /**
   * M3-1 fix-pack: `.catch` fallbacks-to-defaults sweep (final review of
   * Workstream H). `app/settings.tsx`'s mount-time `settings.get()` and its
   * `persist()` chain were the two identified sites in this screen.
   */
  describe('.catch fallback sweep (M3-1 review fix)', () => {
    it('a rejected settings.get() falls back to defaults and exits the loading state', async () => {
      const failingStore: SettingsStore = {
        get: jest.fn(() => Promise.reject(new Error('storage unavailable'))),
        set: jest.fn(() => Promise.resolve()),
      };
      const services = { ...buildStubServices(), settings: failingStore };

      await renderSettings(services);

      await waitFor(() => expect(screen.getByRole('switch', { name: 'Sound' })).toBeOnTheScreen());
      expect(screen.queryByText(/loading/i)).not.toBeOnTheScreen();
      expect(screen.getByRole('switch', { name: 'Sound' }).props.value).toBe(true);
      expect(screen.getByRole('switch', { name: 'Haptics' }).props.value).toBe(true);
      expect(screen.getByRole('switch', { name: 'Reduce motion' }).props.value).toBe(false);
    });

    it('a rejected persist rolls back the optimistic toggle to its pre-toggle value', async () => {
      const flakyStore: SettingsStore = {
        get: jest.fn(() => Promise.resolve<Settings>({ sound: true, haptics: true, reduceMotionOverride: false })),
        set: jest.fn(() => Promise.reject(new Error('write failed'))),
      };
      const services = { ...buildStubServices(), settings: flakyStore };

      await renderSettings(services);
      const soundSwitch = await screen.findByRole('switch', { name: 'Sound' });
      expect(soundSwitch.props.value).toBe(true);

      await fireEvent(soundSwitch, 'change', { nativeEvent: { value: false } });

      // The optimistic flip to `false` rolls back once the rejected write
      // resolves — and the switch re-enables (its own `pending` mark clears
      // in `finally()` regardless of success/failure).
      await waitFor(() => expect(screen.getByRole('switch', { name: 'Sound' }).props.value).toBe(true));
      expect(screen.getByRole('switch', { name: 'Sound' })).toBeEnabled();
    });
  });

  /**
   * H0's review flagged that `KeyValueSettingsStore.set()` is a whole-object
   * read-modify-write: two `set()` calls that overlap (one starts its
   * internal read before the other's write has landed) can silently drop
   * one of the two updates. Reproduced here against a real
   * `KeyValueSettingsStore` over a real (in-memory) `KeyValue` — not a mock
   * — by firing both switches' change events without awaiting between them,
   * so both `onValueChange` handlers run before either has had a chance to
   * finish persisting. Verified this test genuinely catches the bug (not
   * just an always-green assertion) by running it against a scratch
   * unserialized implementation first: it failed with `sound` staying at
   * its old value while `haptics` alone persisted — the classic
   * last-write-wins lost update. The real screen's `persist()` (see
   * app/settings.tsx's file comment) chains every `set()` call onto one
   * shared queue specifically to prevent this.
   *
   * Deliberately the LAST describe block in this file (mirrors
   * test/splash.test.tsx's own documented ordering workaround): firing two
   * events without awaiting between them leaves React's internal `act()`
   * tracking in a state that corrupts unrelated `renderHook()` calls in
   * *later* tests within this same file (confirmed empirically — not an
   * assertion about this screen's own correctness, purely an artifact of
   * two overlapping act() scopes under this React/RNTL version). Ordering
   * this last means there is no later test for it to affect.
   */
  describe('concurrent toggle race (H0 review finding)', () => {
    it('rapid double-toggle of two different switches persists BOTH — no lost update', async () => {
      // Two overlapping fireEvent() dispatches produce React's
      // harmless-but-noisy "overlapping act() calls" warning (both event
      // dispatches are deliberately concurrent here, which is exactly the
      // scenario under test) — silenced rather than asserted on.
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

      const services = buildStubServices();
      await renderSettings(services);

      const soundSwitch = await screen.findByRole('switch', { name: 'Sound' });
      const hapticsSwitch = screen.getByRole('switch', { name: 'Haptics' });
      expect(soundSwitch.props.value).toBe(true);
      expect(hapticsSwitch.props.value).toBe(true);

      const change1 = fireEvent(soundSwitch, 'change', { nativeEvent: { value: false } });
      const change2 = fireEvent(hapticsSwitch, 'change', { nativeEvent: { value: false } });
      await change1;
      await change2;

      await waitFor(async () => {
        const persisted = await services.settings.get();
        expect(persisted.sound).toBe(false);
        expect(persisted.haptics).toBe(false);
      });

      errorSpy.mockRestore();
    });
  });
});
