import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Settings, SettingsStore } from '@wordfall/content-client';

// `mock`-prefixed (babel-plugin-jest-hoist's allowlist for identifiers
// readable from inside a hoisted `jest.mock()` factory — see
// `apps/mobile/test/overlay.test.tsx`'s own file comment for the general
// hoisting mechanism this relies on, applied here to `expo-av` instead of
// `react-native-reanimated`). `createSoundManager` (imported below, AFTER
// this mock is registered) does a lazy, function-scoped `require('expo-av')`
// — this mock only needs to intercept that eventual `require()` call, not
// any static top-level import, so no import-order concern applies here the
// way it does for `react-native-reanimated` + `expo-router/testing-library`
// in that other file.
const mockCreateAsync = jest.fn<(source: number) => Promise<{ sound: { replayAsync: () => Promise<void> } }>>();

jest.mock('expo-av', () => ({
  Audio: {
    Sound: {
      createAsync: (source: number) => mockCreateAsync(source),
    },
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

/** Drains every pending microtask (however many chained `await`s `play()` needs — `settings.get()`, the lazy `require`, `createAsync`, `replayAsync`) before assertions run. A `setTimeout(0)` macrotask, unlike a single `await Promise.resolve()`, is guaranteed to run after the ENTIRE microtask queue has drained, regardless of how many hops deep it is. */
function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('createSoundManager (H8)', () => {
  let createdSounds: Array<{ replayAsync: jest.Mock }>;

  beforeEach(() => {
    createdSounds = [];
    mockCreateAsync.mockReset();
    mockCreateAsync.mockImplementation(async () => {
      const sound = { replayAsync: jest.fn(async () => undefined) };
      createdSounds.push(sound);
      return { sound };
    });
  });

  it('play() returns undefined synchronously — fire-and-forget, never a Promise the caller has to handle', () => {
    const manager = createSoundManager(fakeSettings({ sound: true }));

    expect(manager.play('key')).toBeUndefined();
  });

  it('sound=false: play() never loads or plays — Audio.Sound.createAsync is never called', async () => {
    const manager = createSoundManager(fakeSettings({ sound: false }));

    manager.play('key');
    await flushMicrotasks();

    expect(mockCreateAsync).not.toHaveBeenCalled();
    expect(createdSounds).toHaveLength(0);
  });

  it('sound=true: the first play() for a cue lazily loads it exactly once', async () => {
    const manager = createSoundManager(fakeSettings({ sound: true }));

    manager.play('key');
    await flushMicrotasks();

    expect(mockCreateAsync).toHaveBeenCalledTimes(1);
    expect(createdSounds).toHaveLength(1);
    expect(createdSounds[0]!.replayAsync).toHaveBeenCalledTimes(1);
  });

  it('a second play() of the SAME cue reuses the cached Sound — no second createAsync call, replayAsync called again', async () => {
    const manager = createSoundManager(fakeSettings({ sound: true }));

    manager.play('key');
    await flushMicrotasks();
    manager.play('key');
    await flushMicrotasks();

    expect(mockCreateAsync).toHaveBeenCalledTimes(1);
    expect(createdSounds).toHaveLength(1);
    expect(createdSounds[0]!.replayAsync).toHaveBeenCalledTimes(2);
  });

  it('plays each distinct cue through its own independently-loaded Sound', async () => {
    const manager = createSoundManager(fakeSettings({ sound: true }));

    manager.play('correct');
    manager.play('wrong');
    await flushMicrotasks();

    expect(mockCreateAsync).toHaveBeenCalledTimes(2);
    expect(createdSounds).toHaveLength(2);
  });

  it('checks settings fresh on every play() — a mid-session toggle takes effect on the very next call (no cached snapshot)', async () => {
    const settings = fakeSettings({ sound: false });
    const manager = createSoundManager(settings);

    manager.play('key');
    await flushMicrotasks();
    expect(mockCreateAsync).not.toHaveBeenCalled();

    settings.setSound(true);
    manager.play('key');
    await flushMicrotasks();

    expect(mockCreateAsync).toHaveBeenCalledTimes(1);
  });

  it('swallows a createAsync rejection — a failed sound never surfaces to the caller', async () => {
    mockCreateAsync.mockRejectedValueOnce(new Error('boom'));
    const manager = createSoundManager(fakeSettings({ sound: true }));

    expect(() => manager.play('win')).not.toThrow();
    await flushMicrotasks();
  });

  it('swallows a replayAsync rejection too', async () => {
    mockCreateAsync.mockImplementationOnce(async () => ({
      sound: { replayAsync: jest.fn(async () => Promise.reject(new Error('boom'))) },
    }));
    const manager = createSoundManager(fakeSettings({ sound: true }));

    expect(() => manager.play('lose')).not.toThrow();
    await flushMicrotasks();
  });
});

/**
 * `scripts/make-sounds.ts`'s committed output (H8 step 1's own directly-named
 * test: "files exist, valid RIFF/WAVE header, <10KB"). Validates the
 * COMMITTED files under `assets/sounds/` — this suite never re-runs
 * `make-sounds.ts` itself (it's a one-time generator, not part of the test
 * or build pipeline).
 */
describe('generated sound assets (assets/sounds/*.wav)', () => {
  const SOUND_DIR = path.join(__dirname, '..', 'assets', 'sounds');
  const CUES: SoundCue[] = ['key', 'correct', 'wrong', 'win', 'lose'];

  it.each(CUES)('%s.wav exists, is under 10KB, and has a valid 44.1kHz/16-bit/mono RIFF/WAVE PCM header', (cue) => {
    const filePath = path.join(SOUND_DIR, `${cue}.wav`);
    expect(existsSync(filePath)).toBe(true);

    const buffer = readFileSync(filePath);
    expect(buffer.byteLength).toBeLessThan(10 * 1024);
    expect(buffer.byteLength).toBeGreaterThan(44); // header + at least some sample data

    expect(buffer.toString('ascii', 0, 4)).toBe('RIFF');
    expect(buffer.toString('ascii', 8, 12)).toBe('WAVE');
    expect(buffer.toString('ascii', 12, 16)).toBe('fmt ');
    expect(buffer.readUInt16LE(20)).toBe(1); // PCM
    expect(buffer.readUInt16LE(22)).toBe(1); // mono
    expect(buffer.readUInt32LE(24)).toBe(44100); // sample rate
    expect(buffer.readUInt16LE(34)).toBe(16); // bits per sample
    expect(buffer.toString('ascii', 36, 40)).toBe('data');

    const declaredDataSize = buffer.readUInt32LE(40);
    expect(declaredDataSize).toBe(buffer.byteLength - 44);
  });
});
