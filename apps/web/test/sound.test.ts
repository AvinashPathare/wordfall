import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings, SettingsStore } from '@wordfall/content-client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Intercepts the eventual `import('howler')` (a genuine dynamic import, not
// a static top-level one — see `src/lib/sound.ts`'s own doc comment) the
// same way apps/mobile's own `test/sound.test.ts` intercepts its lazy
// `require('expo-av')`. `vi.mock` hoists and rewrites BOTH static and
// dynamic import forms of the given module id, so this applies here exactly
// as it would to a top-level import.
const mockPlay = vi.fn<() => number>();
const mockHowlCtor = vi.fn<(options: { src: string[] }) => { play: typeof mockPlay }>();

vi.mock('howler', () => ({
  Howl: class {
    play: typeof mockPlay;
    constructor(options: { src: string[] }) {
      mockHowlCtor(options);
      this.play = mockPlay;
    }
  },
}));

import { createSoundManager, type SoundCue } from '../src/lib/sound';

function fakeSettings(initial: Partial<Settings> = {}): SettingsStore & { setSound(value: boolean): void } {
  let current: Settings = { sound: true, haptics: true, reduceMotionOverride: false, ...initial };
  return {
    get: async () => current,
    set: async (key, value) => {
      current = { ...current, [key]: value };
    },
    setSound(value: boolean) {
      current = { ...current, sound: value };
    },
  };
}

/** Drains every pending microtask (however many chained `await`s `play()` needs — `settings.get()`, the lazy dynamic `import()`, the `Howl` construction) before assertions run. A `setTimeout(0)` macrotask, unlike a single `await Promise.resolve()`, is guaranteed to run after the ENTIRE microtask queue has drained, regardless of how many hops deep it is. */
function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('createSoundManager (G8)', () => {
  beforeEach(() => {
    mockPlay.mockReset();
    mockHowlCtor.mockReset();
  });

  it('play() returns undefined synchronously — fire-and-forget, never a Promise the caller has to handle', () => {
    const manager = createSoundManager(fakeSettings({ sound: true }));

    expect(manager.play('key')).toBeUndefined();
  });

  it('sound=false: play() never constructs or plays a Howl', async () => {
    const manager = createSoundManager(fakeSettings({ sound: false }));

    manager.play('key');
    await flushMicrotasks();

    expect(mockHowlCtor).not.toHaveBeenCalled();
    expect(mockPlay).not.toHaveBeenCalled();
  });

  it('sound=true: the first play() for a cue lazily constructs it exactly once, from /sounds/<cue>.wav', async () => {
    const manager = createSoundManager(fakeSettings({ sound: true }));

    manager.play('key');
    await flushMicrotasks();

    expect(mockHowlCtor).toHaveBeenCalledTimes(1);
    expect(mockHowlCtor).toHaveBeenCalledWith({ src: ['/sounds/key.wav'] });
    expect(mockPlay).toHaveBeenCalledTimes(1);
  });

  it('a second play() of the SAME cue reuses the cached Howl — no second construction, play() called again', async () => {
    const manager = createSoundManager(fakeSettings({ sound: true }));

    manager.play('key');
    await flushMicrotasks();
    manager.play('key');
    await flushMicrotasks();

    expect(mockHowlCtor).toHaveBeenCalledTimes(1);
    expect(mockPlay).toHaveBeenCalledTimes(2);
  });

  it('plays each distinct cue through its own independently-constructed Howl', async () => {
    const manager = createSoundManager(fakeSettings({ sound: true }));

    manager.play('correct');
    manager.play('wrong');
    await flushMicrotasks();

    expect(mockHowlCtor).toHaveBeenCalledTimes(2);
    expect(mockHowlCtor).toHaveBeenCalledWith({ src: ['/sounds/correct.wav'] });
    expect(mockHowlCtor).toHaveBeenCalledWith({ src: ['/sounds/wrong.wav'] });
  });

  it('checks settings fresh on every play() — a mid-session toggle takes effect on the very next call (no cached snapshot)', async () => {
    const settings = fakeSettings({ sound: false });
    const manager = createSoundManager(settings);

    manager.play('key');
    await flushMicrotasks();
    expect(mockHowlCtor).not.toHaveBeenCalled();

    settings.setSound(true);
    manager.play('key');
    await flushMicrotasks();

    expect(mockHowlCtor).toHaveBeenCalledTimes(1);
  });

  it('swallows a Howl construction throw — a failed sound never surfaces to the caller', async () => {
    mockHowlCtor.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const manager = createSoundManager(fakeSettings({ sound: true }));

    expect(() => manager.play('win')).not.toThrow();
    await flushMicrotasks();
  });

  it('swallows a play() throw too', async () => {
    mockPlay.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const manager = createSoundManager(fakeSettings({ sound: true }));

    expect(() => manager.play('lose')).not.toThrow();
    await flushMicrotasks();
  });
});

/**
 * Validates the COMMITTED files under `public/sounds/` — byte-identical
 * copies of apps/mobile's own already-validated `assets/sounds/*.wav` (§ M3-6
 * brief: "copy the five files ... byte-identical (cp, don't regenerate)").
 * This suite never re-runs `apps/mobile/scripts/make-sounds.ts` itself.
 */
describe('copied sound assets (public/sounds/*.wav)', () => {
  const WEB_SOUND_DIR = path.join(__dirname, '..', 'public', 'sounds');
  const MOBILE_SOUND_DIR = path.join(__dirname, '..', '..', 'mobile', 'assets', 'sounds');
  const CUES: SoundCue[] = ['key', 'correct', 'wrong', 'win', 'lose'];

  it.each(CUES)('%s.wav is byte-identical to apps/mobile/assets/sounds/%s.wav', (cue) => {
    const webBuffer = readFileSync(path.join(WEB_SOUND_DIR, `${cue}.wav`));
    const mobileBuffer = readFileSync(path.join(MOBILE_SOUND_DIR, `${cue}.wav`));

    expect(webBuffer.equals(mobileBuffer)).toBe(true);
  });
});
