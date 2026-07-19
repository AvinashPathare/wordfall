import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

/**
 * The pending-animation counter (H3b — H4's result overlay gates on this:
 * it waits for `count` to reach 0 before showing itself, the RN equivalent
 * of apps/web's DOM-`whenAnimationsSettle` polling since there is no DOM
 * here to inspect for `getAnimations()`). Only FINITE, round-relevant
 * animations register: the gallows stroke draw-on (`GallowsFigure`) and
 * each reveal-cascade pop (`LetterSlot`). The board pulse and the KeyCap
 * keypress scale are deliberately NEVER registered — both are either
 * infinite (pulse repeats for as long as exactly one distinct letter
 * remains) or too fine-grained/frequent to be a meaningful "round settled"
 * signal (keypress), and registering either would either permanently wedge
 * `count` above 0 (pulse never naturally reaches "finished") or spam
 * begin/end on every tap for no benefit.
 */
export interface PendingAnimations {
  /**
   * Registers one in-flight animation. Returns its own `end()` — call it
   * exactly when that specific animation finishes (or on unmount, if it's
   * still running then). `end()` is idempotent: calling it more than once
   * (e.g. once from a `withTiming` completion callback AND once from an
   * unmount cleanup racing it) is a safe no-op after the first call.
   */
  begin(): () => void;
  /** Number of currently in-flight registered animations, across every registered caller under this provider. */
  count: number;
  /**
   * Synchronous read of the SAME count `count` (state) eventually converges
   * to — resolved off a `useRef` that `begin()`/`end()` mutate directly, in
   * the same call, BEFORE either of them ever calls `setCount` (H4 ground
   * truth). `count` (state) exists for RE-RENDER propagation — a consumer
   * that needs to reactively re-render as the count changes subscribes to
   * it like normal context state — but state updates only apply on a LATER
   * render, one commit after the effect that triggered them. `getCount()`
   * has no such lag: it reads the ref's CURRENT value the instant it's
   * called, including from inside another component's own `useEffect` in
   * the SAME commit. That's what closes H4's one-render-early overlay race:
   * React runs a subtree's `useEffect`s bottom-up, in render order, before
   * moving on to a later sibling/ancestor's effects — so by the time
   * `ResultOverlay`'s (or `RoundContent`'s) own effect calls `getCount()`,
   * every `begin()` any freshly-mounted descendant registered THIS SAME
   * commit (`RevealedLetter`, `DrawOnStroke` — both call `begin()` from
   * their own mount effect) has already run and bumped the ref, even though
   * the `count` STATE those same `begin()` calls also kicked off won't
   * actually be visible via `count` until a subsequent re-render. Reading
   * `count` (state) instead, during an effect that fires in the SAME commit
   * those registrations happen, would see the STALE pre-registration value
   * — exactly the bug `getCount()` exists to avoid.
   */
  getCount(): number;
}

const NOOP_END = (): void => undefined;
const NOOP_GET_COUNT = (): number => 0;

/**
 * Used by any component that calls `usePendingAnimations()` without an
 * ancestor `<AnimationPendingProvider>` — silently becomes a no-op (`begin()`
 * always returns a no-op `end`, `count` is always 0) rather than throwing.
 * This matters for plain unit tests of `GallowsFigure`/`WordBoard`/
 * `LetterSlot` in isolation (this task's own `test/gallows.test.tsx` and
 * `test/cascade.test.tsx` DO wrap in a real provider to assert real
 * counting, but H3a's pre-existing `test/word-board.test.tsx` renders
 * `<WordBoard>` completely standalone and is outside this task's touched-
 * files list — it must keep passing unmodified) — only Play's real mount
 * (one shared provider for the whole screen) ever sees non-zero counts.
 */
const DEFAULT_VALUE: PendingAnimations = { begin: () => NOOP_END, count: 0, getCount: NOOP_GET_COUNT };

const AnimationPendingContext = createContext<PendingAnimations>(DEFAULT_VALUE);

export function AnimationPendingProvider({ children }: { children: ReactNode }): React.JSX.Element {
  // Per-mount state (`useState`, not a module-level counter) — each
  // `<AnimationPendingProvider>` instance owns its own count, so two mounts
  // (e.g. two tests, or a future re-mounted Play) never interfere with each
  // other.
  const [count, setCount] = useState(0);
  // The SAME per-mount count, mirrored into a ref (H4 ground truth — see
  // `getCount()`'s own doc comment above for why both need to exist).
  // `begin()`/`end()` below mutate this ref FIRST, synchronously, before
  // ever calling `setCount` — so it's always at least as up to date as
  // `count` (state), and strictly more up to date within the commit a
  // registration happens in.
  const countRef = useRef(0);

  const begin = useCallback((): (() => void) => {
    countRef.current += 1;
    setCount((current) => current + 1);
    let ended = false;
    return () => {
      if (ended) {
        return;
      }
      ended = true;
      countRef.current = Math.max(0, countRef.current - 1);
      setCount((current) => Math.max(0, current - 1));
    };
  }, []);

  const getCount = useCallback((): number => countRef.current, []);

  return <AnimationPendingContext.Provider value={{ begin, count, getCount }}>{children}</AnimationPendingContext.Provider>;
}

export function usePendingAnimations(): PendingAnimations {
  return useContext(AnimationPendingContext);
}
