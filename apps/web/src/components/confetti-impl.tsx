import { useEffect } from 'react';
import confetti from 'canvas-confetti';
import { tokens } from '@wordfall/design-tokens';

export interface ConfettiImplProps {
  /**
   * The resolved `--category` hex (§ global constraints — category hue is
   * payload data, applied as `--category` on the screen root). Read via
   * `getComputedStyle` by the caller; in jsdom that always comes back `''`
   * (see `ResultOverlay`), so this tolerates an empty/undefined value with
   * the gold design token as a fallback rather than ever burning a raw hex.
   */
  categoryColor?: string | undefined;
}

const BURST_DURATION_MS = 1200;
const BURST_INTERVAL_MS = 200;

function resolveColors(categoryColor?: string): string[] {
  const primary = categoryColor && categoryColor.trim() !== '' ? categoryColor.trim() : tokens.color.gold;
  return [primary, tokens.color.gold, tokens.color.correct];
}

/**
 * The actual `canvas-confetti` effect (§ G4 — code-split via `ConfettiBurst`'s
 * `React.lazy` boundary so this, and the `canvas-confetti` package itself,
 * never land in the always-loaded entry chunk: the win path is the rare
 * case). Fires a short burst sequence over ~1.2s, then stops — never a
 * looping/indefinite effect.
 *
 * § G4 review Fix 2: cleanup previously only cleared the `setInterval`,
 * leaving whatever particles had already fired to keep animating on
 * `canvas-confetti`'s own shared canvas for the rest of their (multi-second)
 * lifetime — including on into a freshly started next round, since nothing
 * about this component unmounting told `canvas-confetti` to stop. Calling
 * `confetti.reset()` on cleanup immediately clears the canvas and resolves
 * any outstanding `confetti()` promises, so a burst never outlives this
 * component.
 */
export default function ConfettiImpl({ categoryColor }: ConfettiImplProps): null {
  useEffect(() => {
    // canvas-confetti is JS/rAF-driven, so the global-css reduced-motion kill
    // block (which only reaches CSS animations/transitions) cannot touch it —
    // gate BOTH web arms here explicitly (M3 final review IMP-1), mirroring
    // mobile's ConfettiBurst `motion.transition === 0` gate.
    // (matchMedia guarded: jsdom doesn't implement it — the attribute arm
    // still applies there, and real browsers always have it.)
    if (
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
      document.documentElement.getAttribute('data-reduce-motion') === 'true'
    ) {
      return;
    }
    const colors = resolveColors(categoryColor);
    const endAt = Date.now() + BURST_DURATION_MS;

    const fire = (): void => {
      void confetti({
        particleCount: 40,
        spread: 70,
        startVelocity: 35,
        origin: { y: 0.4 },
        colors,
      });
    };

    fire();
    const interval = setInterval(() => {
      if (Date.now() >= endAt) {
        clearInterval(interval);
        return;
      }
      fire();
    }, BURST_INTERVAL_MS);

    return () => {
      clearInterval(interval);
      confetti.reset();
    };
  }, [categoryColor]);

  return null;
}
