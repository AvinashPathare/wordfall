import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';
import type { Settings, SettingsStore } from '@wordfall/content-client';

// `mock`-prefixed for babel-plugin-jest-hoist's hoisting allowlist — same
// reasoning as `test/sound.test.ts`'s own `mockCreateAsync`.
const mockImpactAsync = jest.fn<(style?: unknown) => Promise<void>>();
const mockNotificationAsync = jest.fn<(type?: unknown) => Promise<void>>();

jest.mock('expo-haptics', () => ({
  impactAsync: (...args: unknown[]) => mockImpactAsync(...args),
  notificationAsync: (...args: unknown[]) => mockNotificationAsync(...args),
  // Real values (`expo-haptics/build/Haptics.types.d.ts`) — mocked here
  // rather than imported from the real module, but matching them keeps this
  // mock's assertions meaningful (e.g. `toHaveBeenCalledWith('medium')`)
  // instead of an opaque mock-only sentinel.
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy', Soft: 'soft', Rigid: 'rigid' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

import { useHaptics } from '../src/lib/haptics';

function fakeSettings(initial: Partial<Settings> = {}): SettingsStore & { setHaptics(value: boolean): void } {
  let current: Settings = { sound: true, haptics: true, reduceMotionOverride: false, ...initial };
  return {
    get: async () => current,
    set: async (key, value) => {
      current = { ...current, [key]: value };
    },
    setHaptics(value: boolean) {
      current = { ...current, haptics: value };
    },
  };
}

/** See test/sound.test.ts's own comment — a macrotask flush, not a single microtask `await`, to clear every chained `await` inside `tick()`. */
function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('useHaptics (H8)', () => {
  beforeEach(() => {
    mockImpactAsync.mockReset();
    mockImpactAsync.mockResolvedValue(undefined);
    mockNotificationAsync.mockReset();
    mockNotificationAsync.mockResolvedValue(undefined);
  });

  it('haptics=false: tick() never calls expo-haptics, for any kind', async () => {
    const { result } = await renderHook(() => useHaptics(fakeSettings({ haptics: false })));

    result.current.tick('wrong');
    result.current.tick('win');
    result.current.tick('lose');
    await flushMicrotasks();

    expect(mockImpactAsync).not.toHaveBeenCalled();
    expect(mockNotificationAsync).not.toHaveBeenCalled();
  });

  it('haptics=true: "wrong" fires an impactAsync(Medium) tick, no notification', async () => {
    const { result } = await renderHook(() => useHaptics(fakeSettings({ haptics: true })));

    result.current.tick('wrong');
    await flushMicrotasks();

    expect(mockImpactAsync).toHaveBeenCalledWith('medium');
    expect(mockNotificationAsync).not.toHaveBeenCalled();
  });

  it('haptics=true: "win" fires a notificationAsync(Success) tick, no impact', async () => {
    const { result } = await renderHook(() => useHaptics(fakeSettings({ haptics: true })));

    result.current.tick('win');
    await flushMicrotasks();

    expect(mockNotificationAsync).toHaveBeenCalledWith('success');
    expect(mockImpactAsync).not.toHaveBeenCalled();
  });

  it('haptics=true: "lose" fires a notificationAsync(Error) tick', async () => {
    const { result } = await renderHook(() => useHaptics(fakeSettings({ haptics: true })));

    result.current.tick('lose');
    await flushMicrotasks();

    expect(mockNotificationAsync).toHaveBeenCalledWith('error');
  });

  it('checks settings fresh on every tick() — a mid-session toggle takes effect immediately, not just for a future hook instance', async () => {
    const settings = fakeSettings({ haptics: false });
    const { result } = await renderHook(() => useHaptics(settings));

    result.current.tick('wrong');
    await flushMicrotasks();
    expect(mockImpactAsync).not.toHaveBeenCalled();

    settings.setHaptics(true);
    result.current.tick('wrong');
    await flushMicrotasks();

    expect(mockImpactAsync).toHaveBeenCalledTimes(1);
  });

  it('lazily requires expo-haptics only once, reusing it across ticks', async () => {
    const { result } = await renderHook(() => useHaptics(fakeSettings({ haptics: true })));

    result.current.tick('wrong');
    result.current.tick('win');
    await flushMicrotasks();

    expect(mockImpactAsync).toHaveBeenCalledTimes(1);
    expect(mockNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('swallows an impactAsync rejection — tick() never throws or leaves an unhandled rejection', async () => {
    mockImpactAsync.mockRejectedValueOnce(new Error('boom'));
    const { result } = await renderHook(() => useHaptics(fakeSettings({ haptics: true })));

    expect(() => result.current.tick('wrong')).not.toThrow();
    await flushMicrotasks();
  });

  it('returns a referentially stable controller across re-renders', async () => {
    const { result, rerender } = await renderHook(() => useHaptics(fakeSettings({ haptics: true })));

    const first = result.current;
    await rerender(undefined);

    expect(result.current).toBe(first);
  });
});
