import type { SettingsStore } from '@wordfall/content-client';

export type SoundCue = 'key' | 'correct' | 'wrong' | 'win' | 'lose';

export interface SoundManager {
  play(cue: SoundCue): void;
}

/**
 * Static, literal `require()`s per cue — Metro's asset pipeline (and
 * jest-expo's own asset transform, under test) needs a statically
 * analyzable path per call to register/hash each `.wav` into the bundle; a
 * computed `require(`../../assets/sounds/${cue}.wav`)` can't be resolved
 * that way. Each resolves to a Metro asset-registry id (a `number`) at
 * require time — this is cheap (no native/audio work happens here, just a
 * bundler asset reference), so doing it at module scope (rather than lazily,
 * unlike `expo-audio` itself below) is fine even for players who never
 * trigger a sound.
 */
const CUE_ASSETS: Record<SoundCue, number> = {
  key: require('../../assets/sounds/key.wav') as number,
  correct: require('../../assets/sounds/correct.wav') as number,
  wrong: require('../../assets/sounds/wrong.wav') as number,
  win: require('../../assets/sounds/win.wav') as number,
  lose: require('../../assets/sounds/lose.wav') as number,
};

/**
 * The one slice of `expo-audio`'s `AudioPlayer` this module actually uses —
 * kept narrow so the lazy `require()` below can be typed without importing
 * `expo-audio`'s own types at module scope.
 */
interface LoadedSound {
  /** Starts playback from the current position (native command, not a Promise — see `expo-audio`'s own doc examples, which call this immediately after creating a not-yet-loaded player). */
  play(): void;
  /** Resolves once the seek has actually applied — awaited here so "reset to the start" genuinely happens before `play()` fires, rather than racing it. */
  seekTo(seconds: number): Promise<unknown>;
}

interface ExpoAudioModule {
  createAudioPlayer(source: number): LoadedSound;
}

/**
 * Builds a `SoundManager` over `expo-audio` (H8, F-END/§4 "fluid,
 * attractive" polish; ported from `expo-av` in M3-8 — `expo-av` is
 * deprecated in favor of `expo-audio`/`expo-video` as of Expo SDK 54+).
 * `settings` is read fresh via `settings.get()` on every single `play()`
 * call — never cached into a local snapshot at construction time — so a
 * player flipping the sound toggle mid-round takes effect on their very
 * next guess, not just their next app launch (H6 review flagged exactly this
 * staleness risk for the sibling `reduceMotionOverride` setting; the same
 * discipline applies here). Unchanged by the `expo-audio` port.
 *
 * **Lazy `expo-audio` load (ground truth: "never at module load").** A plain
 * function-scoped `require('expo-audio')` (not a top-level `import`) — the
 * same lazy-native-module pattern `src/lib/storage.ts` already uses for
 * `react-native-mmkv` — called for the first time only once a `play()` call
 * has already confirmed `sound` is enabled. A player with sound OFF for
 * their whole session never pays `expo-audio`'s native-module init cost at
 * all; a player with sound ON pays it exactly once, on their first cue.
 * Unchanged by the port.
 *
 * **Sound object reuse.** Each cue's `AudioPlayer` is created (via
 * `createAudioPlayer`) at most once per `SoundManager` instance and cached
 * by cue. Unlike the old `expo-av` port, the cache holds the player object
 * directly (`Map<SoundCue, LoadedSound>`), not a `Promise<LoadedSound>`:
 * `expo-av`'s `Audio.Sound.createAsync` was itself async (it only resolved
 * once the sound had finished loading), which is exactly why that cache had
 * to hold a `Promise` — two `play()` calls for the same cue landing before
 * the first load resolved needed to share one in-flight load rather than
 * race two `createAsync` calls. `expo-audio`'s `createAudioPlayer` is
 * SYNCHRONOUS (it returns an `AudioPlayer` immediately and loads in the
 * background — see its own doc comment/examples, which call `.play()` on it
 * right away with no separate "wait until loaded" step), which removes that
 * race window entirely: because JS is single-threaded, nothing can run
 * between this function's cache-miss check and its `sounds.set(cue, ...)`
 * call, so a plain synchronous cache is the direct, correct analogue — not
 * a simplification that loses behavior.
 *
 * **Replay-from-start semantics.** Every `play()` call — including the very
 * first, mirroring `expo-av`'s `replayAsync()` (seek to 0, then play) rather
 * than `playAsync()` (resume from wherever playback left off) — awaits
 * `seekTo(0)` before calling the (synchronous, non-Promise) `play()`. This
 * keeps rapid repeated cues (e.g. mashing the same key) restarting cleanly
 * from the top instead of layering/resuming oddly.
 *
 * **Fire-and-forget, errors swallowed.** `play()` itself is synchronous and
 * void — it kicks off an async IIFE and returns immediately, never handing
 * the caller a `Promise` to await (callers are UI event handlers, not async
 * flows). Anything that throws/rejects inside — a missing native module, a
 * decode failure, whatever — is caught and silently dropped: a failed sound
 * effect must never surface as a gameplay error or an unhandled rejection.
 * Unchanged by the port.
 */
export function createSoundManager(settings: SettingsStore): SoundManager {
  let audioModule: ExpoAudioModule | null = null;
  const sounds = new Map<SoundCue, LoadedSound>();

  function getSound(cue: SoundCue, mod: ExpoAudioModule): LoadedSound {
    let cached = sounds.get(cue);
    if (!cached) {
      cached = mod.createAudioPlayer(CUE_ASSETS[cue]);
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
          if (!audioModule) {
            audioModule = require('expo-audio') as ExpoAudioModule;
          }
          const sound = getSound(cue, audioModule);
          await sound.seekTo(0);
          sound.play();
        } catch {
          // Swallowed — a failed sound must never affect gameplay.
        }
      })();
    },
  };
}
