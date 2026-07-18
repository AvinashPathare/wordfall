import { describe, expect, it, jest, afterEach } from '@jest/globals';
import { AccessibilityInfo } from 'react-native';
import { renderHook, waitFor } from '@testing-library/react-native';
import { tokens } from '@wordfall/design-tokens';
import { useMotion } from '../src/lib/motion';

describe('useMotion', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns the token durations unchanged when OS reduce-motion is off', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);

    // RNTL's renderHook is async (it awaits the underlying render()) —
    // must be awaited, otherwise `{ result }` destructures off the raw
    // Promise instead of its resolved value.
    const { result } = await renderHook(() => useMotion());

    await waitFor(() => expect(result.current.reveal).toBe(tokens.motion.reveal));

    expect(result.current).toEqual({
      reveal: tokens.motion.reveal,
      keypress: tokens.motion.keypress,
      stroke: tokens.motion.stroke,
      overlayDelay: tokens.motion.overlayDelay,
      transition: tokens.motion.transitionMax,
      scale: tokens.motion.keypressScale,
    });
  });

  it('zeroes every duration when AccessibilityInfo.isReduceMotionEnabled() resolves true', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);

    const { result } = await renderHook(() => useMotion());

    await waitFor(() => expect(result.current.reveal).toBe(0));

    expect(result.current.keypress).toBe(0);
    expect(result.current.stroke).toBe(0);
    expect(result.current.overlayDelay).toBe(0);
    expect(result.current.transition).toBe(0);
  });

  it('does NOT zero `scale` under reduce-motion — it is a visual target value, not a duration (see motion.ts doc comment)', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);

    const { result } = await renderHook(() => useMotion());

    await waitFor(() => expect(result.current.reveal).toBe(0));

    expect(result.current.scale).toBe(tokens.motion.keypressScale);
  });

  it('starts with full motion synchronously (before the async AccessibilityInfo check resolves), then updates', async () => {
    let resolveCheck: (value: boolean) => void = () => undefined;
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveCheck = resolve;
      })
    );

    const { result } = await renderHook(() => useMotion());

    expect(result.current.reveal).toBe(tokens.motion.reveal);

    resolveCheck(true);

    await waitFor(() => expect(result.current.reveal).toBe(0));
  });
});
