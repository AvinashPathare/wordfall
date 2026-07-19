import type { SettingsStore } from '@wordfall/content-client';

export type SoundCue = 'key' | 'correct' | 'wrong' | 'win' | 'lose';

export interface SoundManager {
  play(cue: SoundCue): void;
}

/**
 * Static asset URLs into `public/sounds/` (byte-identical copies of
 * apps/mobile's `assets/sounds/*.wav` — see that directory's own generator
 * for provenance). Vite serves `public/` verbatim at the site root, so these
 * are plain runtime string paths — no bundler asset pipeline involved, and
 * (unlike apps/mobile's Metro `require()` registry) no cost at module load
 * either way: a path string is free to construct even for a player who
 * never triggers a sound.
 */
const CUE_ASSETS: Record<SoundCue, string> = {
  key: '/sounds/key.wav',
  correct: '/sounds/correct.wav',
  wrong: '/sounds/wrong.wav',
  win: '/sounds/win.wav',
  lose: '/sounds/lose.wav',
};

/** The one slice of `howler`'s `Howl` this module actually uses — kept narrow so the lazy `import('howler')` below can be typed without pulling howler's own types into this module's public surface. */
interface HowlLike {
  play(): number;
}

interface HowlerModule {
  Howl: new (options: { src: string[] }) => HowlLike;
}

/**
 * Builds a `SoundManager` over `howler` (G8, F-END/§4 "fluid, attractive"
 * polish) — ports apps/mobile's `createSoundManager` (H8, `expo-av`-backed)
 * 1:1. `settings` is read fresh via `settings.get()` on every single
 * `play()` call — never cached into a local snapshot at construction time —
 * so a player flipping the sound toggle mid-round takes effect on their very
 * next guess, not just their next page load (mobile parity — H6/H8's own
 * staleness discipline applies here too).
 *
 * **Lazy `howler` load (ground truth: "never in the static entry chunk").**
 * A genuine dynamic `import('howler')` — not a static top-level `import` —
 * called for the first time only once a `play()` call has already confirmed
 * `sound` is enabled. A player with sound OFF for their whole session never
 * pays howler's parse/eval cost at all (it lands in its own Rollup chunk,
 * never the always-loaded entry bundle — § global constraints, entry ≤300KB
 * gz); a player with sound ON pays it exactly once, on their first cue.
 *
 * **Sound object reuse.** Each cue's `Howl` is constructed at most once per
 * `SoundManager` instance and cached by cue — a `Promise` is cached (not
 * just the resolved `Howl`), so two `play()` calls for the same cue landing
 * before the first construction resolves still share one in-flight
 * construction rather than racing two `new Howl()` calls (howler itself
 * queues `play()` until the underlying asset has actually loaded, so
 * constructing once and calling `.play()` again on subsequent cues needs no
 * extra "is it loaded yet" bookkeeping here). The `import('howler')` call
 * itself gets the SAME treatment, one level up: `loadHowler()` caches the
 * in-flight import `Promise` (not just the eventually-resolved module), so
 * two `play()` calls for two DIFFERENT cues landing in the same tick (before
 * either has awaited its way to the `if (!howlerModulePromise)` check) still
 * share one `import()` call rather than each independently kicking one off —
 * genuinely two concurrent dynamic imports of the same specifier resolve to
 * the same module either way, but caching the promise avoids the redundant
 * module-graph work, and (per this module's own tests) is what keeps the
 * "load exactly once" guarantee holding even when `play()` is called for
 * several distinct cues back-to-back with no `await` in between.
 *
 * **Fire-and-forget, errors swallowed.** `play()` itself is synchronous and
 * void — it kicks off an async IIFE and returns immediately, never handing
 * the caller a `Promise` to await (callers are UI event handlers, not async
 * flows). Anything that throws/rejects inside — a failed dynamic import, a
 * decode failure, whatever — is caught and silently dropped: a failed sound
 * effect must never surface as a gameplay error or an unhandled rejection.
 */
export function createSoundManager(settings: SettingsStore): SoundManager {
  let howlerModulePromise: Promise<HowlerModule> | null = null;
  const sounds = new Map<SoundCue, Promise<HowlLike>>();

  function loadHowler(): Promise<HowlerModule> {
    if (!howlerModulePromise) {
      // On rejection, reset the cache so the NEXT play() retries the import
      // (M3-6 review): without this, one transient failure (stale chunk hash
      // after a redeploy, network blip) would leave the rejected promise
      // cached and sound silently dead for the rest of this SoundManager's
      // life — mobile's require()-based loader self-heals the same way.
      howlerModulePromise = import('howler').catch((error: unknown) => {
        howlerModulePromise = null;
        throw error;
      });
    }
    return howlerModulePromise;
  }

  function getSound(cue: SoundCue, Howl: HowlerModule['Howl']): Promise<HowlLike> {
    let cached = sounds.get(cue);
    if (!cached) {
      cached = Promise.resolve(new Howl({ src: [CUE_ASSETS[cue]] }));
      sounds.set(cue, cached);
    }
    return cached;
  }

  return {
    play(cue: SoundCue): void {
      void (async () => {
        try {
          const current = await settings.get();
          if (!current.sound) {
            return;
          }
          const howlerModule = await loadHowler();
          const sound = await getSound(cue, howlerModule.Howl);
          sound.play();
        } catch {
          // Swallowed — a failed sound must never affect gameplay.
        }
      })();
    },
  };
}
