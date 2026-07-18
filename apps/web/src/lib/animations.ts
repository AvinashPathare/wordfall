export interface WhenAnimationsSettleOptions {
  /**
   * Overrides how running animations are discovered — tests inject a fake
   * list of `{ finished }` objects here to control settle timing without a
   * real `Element.getAnimations` (jsdom doesn't implement it at all).
   */
  getAnimations?: () => Array<Pick<Animation, 'finished'>>;
}

/**
 * Resolves once every animation running on `el` (and, in real browsers, its
 * descendants — see `{ subtree: true }` below) has settled, one way or
 * another. This is deliberately an *animation promise*, never a timeout:
 * the `ResultOverlay` visibility gate (§ G4) waits on this so it never pops
 * up mid-reveal-cascade or mid-gallows-stroke, and never has a magic number
 * to keep in sync with the motion tokens that drive those animations.
 *
 * Two paths resolve immediately, with no animation to wait on at all:
 *  - Zero animations are currently running (`getAnimations()` returns `[]`).
 *  - The environment has no `Element.getAnimations` at all (jsdom, today).
 *    `prefers-reduced-motion: reduce` doesn't need special-casing here
 *    either — global.css already zeroes every duration to ~0, so any
 *    animation that *is* found settles essentially instantly on its own.
 *
 * A cancelled animation rejects its `finished` promise rather than
 * resolving it — `Promise.allSettled` (not `Promise.all`) means that still
 * lets the overall promise settle instead of leaving callers waiting
 * forever (or having to remember to `.catch()`).
 */
export function whenAnimationsSettle(el: Element, opts?: WhenAnimationsSettleOptions): Promise<void> {
  const getAnimations = opts?.getAnimations ?? defaultGetAnimations(el);
  const animations = getAnimations();

  if (animations.length === 0) {
    return Promise.resolve();
  }

  return Promise.allSettled(animations.map((animation) => animation.finished)).then(() => undefined);
}

function defaultGetAnimations(el: Element): () => Array<Pick<Animation, 'finished'>> {
  const target = el as Element & { getAnimations?: (options?: { subtree?: boolean }) => Animation[] };
  if (typeof target.getAnimations !== 'function') {
    return () => [];
  }
  return () => target.getAnimations!({ subtree: true });
}
