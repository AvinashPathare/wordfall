/**
 * Retry-after-rejection for the lazy howler import (M3-6 review, Important):
 * a transient dynamic-import failure (stale chunk hash after a redeploy, a
 * network blip) must NOT leave the rejected promise cached — the next play()
 * retries the import, mirroring mobile's require()-based self-healing.
 *
 * Lives in its own file because it needs `vi.resetModules()` +
 * `vi.doMock('howler', ...)` with a stateful throw-once factory — the main
 * sound.test.ts uses the ordinary hoisted `vi.mock`, whose single factory
 * evaluation can't model "first import rejects, second succeeds". Verified a
 * genuine catcher by mutation: reverting loadHowler to the non-resetting
 * naive cache makes this fail (ctor never called, factory invoked once).
 */
import { describe, expect, it, vi } from 'vitest';

let factoryCalls = 0;
const ctorSpy = vi.fn();

describe('loadHowler retry after a rejected import', () => {
  it('a rejected first import is retried by the next play()', async () => {
    vi.resetModules();
    vi.doMock('howler', () => {
      factoryCalls += 1;
      if (factoryCalls === 1) {
        throw new Error('simulated chunk-load failure');
      }
      return {
        Howl: class {
          play = () => 0;
          constructor(options: { src: string[] }) {
            ctorSpy(options);
          }
        },
      };
    });
    const { createSoundManager } = await import('../src/lib/sound');
    const settings = { get: () => Promise.resolve({ sound: true, haptics: true, reduceMotionOverride: false }), set: () => Promise.resolve() };
    const manager = createSoundManager(settings as never);

    manager.play('key');
    await new Promise((r) => setTimeout(r, 0));
    expect(ctorSpy).not.toHaveBeenCalled(); // first import rejected, swallowed

    manager.play('key');
    await new Promise((r) => setTimeout(r, 0));
    expect(ctorSpy).toHaveBeenCalledTimes(1); // retried and succeeded
    expect(factoryCalls).toBe(2);
  });
});
