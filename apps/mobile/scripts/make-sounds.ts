/**
 * make-sounds: generates the five short WAV sound-effect cues
 * `src/lib/sound.ts` (H8) plays — key/correct/wrong/win/lose. Pure Node, no
 * third-party dependencies — not even a WAV-writing library: this builds the
 * 44-byte RIFF/WAVE PCM header and the raw 16-bit sample data by hand, so
 * there's nothing to install and nothing that can drift from a library's own
 * defaults or licensing.
 *
 * Each cue is one or more short sine-wave "notes" concatenated back to back.
 * Every note gets its own quick attack/decay envelope (a few ms linear
 * fade-in, then an exponential decay to near-silence by the note's own end)
 * — this both gives each cue a percussive "blip" character and avoids the
 * audible click a hard-edged sine wave would otherwise produce at the very
 * start/end of playback (and, for the two-note cues, at the seam between
 * notes). 44.1kHz / 16-bit / mono throughout, per the H8 brief.
 *
 * Durations here are deliberately shorter than the brief's own illustrative
 * "80-250ms" range would allow for every cue — the harder, directly-tested
 * constraint is "<10KB per file" (see `test/sound.test.ts`'s "generated
 * sound assets" suite), and at 44.1kHz/16-bit/mono, PCM audio runs
 * ~88.2 bytes/ms before the 44-byte header, so 250ms alone would be
 * ~21.5KB — well over budget. Every cue below tops out around 8.9KB
 * (100ms), comfortably inside the limit while staying in the same
 * "quick blip" family the brief describes.
 *
 * Assumes a little-endian host (true of every realistic dev machine and CI
 * runner this repo builds on — x86/ARM64 both are) — `Int16Array`'s backing
 * buffer is written in the platform's native byte order, and WAV's PCM
 * format requires little-endian samples, so no explicit byte-swap is done.
 *
 * Usage: `pnpm exec tsx apps/mobile/scripts/make-sounds.ts` — run once,
 * commit the five resulting `assets/sounds/*.wav` files (not regenerated at
 * build or test time; `test/sound.test.ts` validates the committed output,
 * it does not re-run this script).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SAMPLE_RATE = 44100;
const BITS_PER_SAMPLE = 16;
const CHANNELS = 1;
/** Headroom below full-scale (Int16 max) — keeps concatenated/overlapping envelope peaks from ever clipping. */
const AMPLITUDE = 0.5;
/** Linear fade-in length, ms — avoids an onset click at each note's start. */
const ATTACK_MS = 4;
/** Exponential decay time-constant divisor, applied over each note's own duration (bigger = faster decay to silence by the note's end). */
const DECAY_RATE = 6;

interface Note {
  frequencyHz: number;
  durationMs: number;
}

/** One sine-wave "note" rendered to Int16 PCM samples, shaped by a short linear attack then an exponential decay envelope. */
function renderNote({ frequencyHz, durationMs }: Note): Int16Array {
  const sampleCount = Math.round((durationMs / 1000) * SAMPLE_RATE);
  const attackSamples = Math.round((ATTACK_MS / 1000) * SAMPLE_RATE);
  const samples = new Int16Array(sampleCount);

  for (let i = 0; i < sampleCount; i += 1) {
    const t = i / SAMPLE_RATE;
    const attackEnvelope = attackSamples > 0 ? Math.min(1, i / attackSamples) : 1;
    const decayEnvelope = Math.exp(-DECAY_RATE * (i / sampleCount));
    const envelope = attackEnvelope * decayEnvelope;
    const value = Math.sin(2 * Math.PI * frequencyHz * t) * envelope * AMPLITUDE;
    samples[i] = Math.round(value * 32767);
  }

  return samples;
}

/** Concatenates one or more notes (each independently enveloped — see `renderNote`) into a single Int16 PCM sample buffer. */
function renderCue(notes: Note[]): Int16Array {
  const parts = notes.map(renderNote);
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Int16Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Wraps raw Int16 PCM samples in a standard 44-byte RIFF/WAVE PCM header (canonical layout — no extra chunks). */
function toWavBuffer(samples: Int16Array): Buffer {
  const dataSize = samples.length * 2;
  const blockAlign = (CHANNELS * BITS_PER_SAMPLE) / 8;
  const byteRate = SAMPLE_RATE * blockAlign;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // audio format 1 = PCM
  header.writeUInt16LE(CHANNELS, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(BITS_PER_SAMPLE, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  const data = Buffer.from(samples.buffer as ArrayBuffer, samples.byteOffset, dataSize);
  return Buffer.concat([header, data]);
}

/** Distinct pitches per cue (H8 ground truth) — key/correct/wrong are single blips, win/lose are two-note arpeggios (rising/falling). */
const CUES: Record<string, Note[]> = {
  key: [{ frequencyHz: 440, durationMs: 80 }],
  correct: [{ frequencyHz: 660, durationMs: 100 }],
  wrong: [{ frequencyHz: 220, durationMs: 100 }],
  win: [
    { frequencyHz: 523.25, durationMs: 50 },
    { frequencyHz: 783.99, durationMs: 50 },
  ],
  lose: [
    { frequencyHz: 392.0, durationMs: 50 },
    { frequencyHz: 220.0, durationMs: 50 },
  ],
};

const OUTPUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sounds');

function main(): void {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  for (const [name, notes] of Object.entries(CUES)) {
    const wav = toWavBuffer(renderCue(notes));
    const outPath = path.join(OUTPUT_DIR, `${name}.wav`);
    writeFileSync(outPath, wav);
    console.log(`wrote ${outPath} (${wav.length} bytes)`);
  }
}

main();
