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
 * unlike `expo-av` itself below) is fine even for players who never
 * trigger a sound.
 */
const CUE_ASSETS: Record<SoundCue, number> = {
  key: require('../../assets/sounds/key.wav') as number,
  correct: require('../../assets/sounds/correct.wav') as number,
  wrong: require('../../assets/sounds/wrong.wav') as number,
  win: require('../../assets/sounds/win.wav') as number,
  lose: require('../../assets/sounds/lose.wav') as number,
};

/** The one slice of `expo-av`'s `Audio.Sound` this module actually uses — kept narrow so the lazy `require()` below can be typed without importing `expo-av`'s own types at module scope. */
interface LoadedSound {
  replayAsync(): Promise<unknown>;
}

interface ExpoAvModule {
  Audio: {
    Sound: {
      createAsync(source: number): Promise<{ sound: LoadedSound }>;
    };
  };
}

/**
 * Builds a `SoundManager` over `expo-av` (H8, F-END/§4 "fluid, attractive"
 * polish). `settings` is read fresh via `settings.get()` on every single
 * `play()` call — never cached into a local snapshot at construction time —
 * so a player flipping the sound toggle mid-round takes effect on their very
 * next guess, not just their next app launch (H6 review flagged exactly this
 * staleness risk for the sibling `reduceMotionOverride` setting; the same
 * discipline applies here).
 *
 * **Lazy `expo-av` load (ground truth: "never at module load").** A plain
 * function-scoped `require('expo-av')` (not a top-level `import`) — the same
 * lazy-native-module pattern `src/lib/storage.ts` already uses for
 * `react-native-mmkv` — called for the first time only once a `play()` call
 * has already confirmed `sound` is enabled. A player with sound OFF for
 * their whole session never pays `expo-av`'s native-module init cost at all;
 * a player with sound ON pays it exactly once, on their first cue.
 *
 * **Sound object reuse.** Each cue's `Audio.Sound` is created (via
 * `Audio.Sound.createAsync`) at most once per `SoundManager` instance and
 * cached by cue — a `Promise` is cached (not just the resolved `Sound`), so
 * two `play()` calls for the same cue landing before the first load
 * resolves still share one in-flight load rather than racing two
 * `createAsync` calls. Every later `play()` for that cue just calls the
 * cached sound's own `replayAsync()` (seeks to 0 and plays), never
 * re-loading.
 *
 * **Fire-and-forget, errors swallowed.** `play()` itself is synchronous and
 * void — it kicks off an async IIFE and returns immediately, never handing
 * the caller a `Promise` to await (callers are UI event handlers, not async
 * flows). Anything that throws/rejects inside — a missing native module, a
 * decode failure, whatever — is caught and silently dropped: a failed sound
 * effect must never surface as a gameplay error or an unhandled rejection.
 */
export function createSoundManager(settings: SettingsStore): SoundManager {
  let avModule: ExpoAvModule | null = null;
  const sounds = new Map<SoundCue, Promise<LoadedSound>>();

  function getSound(cue: SoundCue, Audio: ExpoAvModule['Audio']): Promise<LoadedSound> {
    let cached = sounds.get(cue);
    if (!cached) {
      cached = Audio.Sound.createAsync(CUE_ASSETS[cue]).then(({ sound }) => sound);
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
          if (!avModule) {
            avModule = require('expo-av') as ExpoAvModule;
          }
          const sound = await getSound(cue, avModule.Audio);
          await sound.replayAsync();
        } catch {
          // Swallowed — a failed sound must never affect gameplay.
        }
      })();
    },
  };
}
