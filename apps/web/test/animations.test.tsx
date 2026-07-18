import { describe, expect, it } from 'vitest';
import { whenAnimationsSettle } from '../src/lib/animations';

/**
 * `whenAnimationsSettle` is the "animation promise, not a magic timeout"
 * gate behind `ResultOverlay`'s visibility (§ G4 brief step 1). It never
 * uses a timer — it only ever resolves once every animation it's told
 * about (via `getAnimations`) has settled, one way or another.
 */
describe('whenAnimationsSettle', () => {
  it('resolves immediately when the element has zero animations (jsdom: no Element.getAnimations at all)', async () => {
    const el = document.createElement('div');
    // jsdom does not implement Element.getAnimations — this is the real
    // production path a plain render exercises, not a stand-in for a mock.
    expect((el as { getAnimations?: unknown }).getAnimations).toBeUndefined();

    let settled = false;
    void whenAnimationsSettle(el).then(() => {
      settled = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(true);
  });

  it('resolves immediately with an explicit empty getAnimations() (e.g. the reduced-motion path)', async () => {
    const el = document.createElement('div');

    let settled = false;
    void whenAnimationsSettle(el, { getAnimations: () => [] }).then(() => {
      settled = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(true);
  });

  it('resolves only after every injected fake animation\'s finished promise resolves', async () => {
    const el = document.createElement('div');
    let resolveA!: () => void;
    let resolveB!: () => void;
    const a = new Promise<Animation>((resolve) => {
      resolveA = () => resolve({} as Animation);
    });
    const b = new Promise<Animation>((resolve) => {
      resolveB = () => resolve({} as Animation);
    });

    let settled = false;
    void whenAnimationsSettle(el, { getAnimations: () => [{ finished: a }, { finished: b }] }).then(() => {
      settled = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);

    resolveA();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false); // b is still pending

    resolveB();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(true);
  });

  it('a rejected finished promise (a cancelled animation) still lets the overall promise settle — allSettled, not all', async () => {
    const el = document.createElement('div');
    let rejectA!: (err: unknown) => void;
    const a = new Promise<Animation>((_resolve, reject) => {
      rejectA = reject;
    });
    const b = Promise.resolve({} as Animation);

    let settled = false;
    let rejected = false;
    void whenAnimationsSettle(el, { getAnimations: () => [{ finished: a }, { finished: b }] })
      .then(() => {
        settled = true;
      })
      .catch(() => {
        rejected = true;
      });

    rejectA(new Error('cancelled'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(settled).toBe(true);
    expect(rejected).toBe(false);
  });

  it('calls the injected getAnimations() rather than the element\'s own (when both are available)', async () => {
    const el = document.createElement('div');
    let calls = 0;
    await whenAnimationsSettle(el, {
      getAnimations: () => {
        calls += 1;
        return [];
      },
    });
    expect(calls).toBe(1);
  });

  // § G4 review Fix 1a: an infinite CSS animation (e.g. WordBoard's "one
  // letter left" pulse — `animation-iteration-count: infinite`) has a
  // `finished` promise that never settles on its own. Left in the
  // `Promise.allSettled` set, it would deadlock this gate forever (a lost
  // round with exactly one distinct unrevealed letter never mounts the
  // ResultOverlay). Excluded up front via `effect.getTiming().iterations`.
  it('excludes an animation whose effect reports iterations: Infinity — resolves once the finite one settles, without ever awaiting the infinite one\'s finished', async () => {
    const el = document.createElement('div');
    // Deliberately never resolves/rejects: if the implementation still
    // awaits this one, the assertion below stays false forever (fails
    // loudly, doesn't hang the test — nothing in this test itself awaits
    // the whole `Promise.allSettled` chain).
    const neverSettles = new Promise<Animation>(() => {});
    let resolveFinite!: () => void;
    const finite = new Promise<Animation>((resolve) => {
      resolveFinite = () => resolve({} as Animation);
    });

    const infiniteFake = {
      finished: neverSettles,
      effect: { getTiming: () => ({ iterations: Infinity }) },
    };
    const finiteFake = { finished: finite };

    let settled = false;
    void whenAnimationsSettle(el, { getAnimations: () => [infiniteFake, finiteFake] }).then(() => {
      settled = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);

    resolveFinite();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(true);
  });

  it('a fake animation with no effect at all is still awaited (regression: missing effect/getTiming is treated as finite, not filtered out)', async () => {
    const el = document.createElement('div');
    let resolveA!: () => void;
    const a = new Promise<Animation>((resolve) => {
      resolveA = () => resolve({} as Animation);
    });

    let settled = false;
    void whenAnimationsSettle(el, { getAnimations: () => [{ finished: a }] }).then(() => {
      settled = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);

    resolveA();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(true);
  });
});
