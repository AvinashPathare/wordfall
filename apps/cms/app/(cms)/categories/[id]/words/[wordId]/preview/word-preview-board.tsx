'use client';

import { useMemo, useState, type CSSProperties } from 'react';
import { startRound, type RoundState } from '@wordfall/game-core';
import { WordBoard } from '@wordfall/word-board';
import { revealNextLetter, revealSequence } from '../../../../../../../src/lib/preview';

interface WordPreviewBoardProps {
  word: { id: string; text: string };
  /** The category's raw hex color (`categories.color`) — set inline as the
   * `--category` custom property `WordBoard`'s own styling reads, exactly
   * the way apps/web's `Play.tsx` does (`style={{ '--category':
   * category.color }}`). Content, not app styling — see `globals.css`'s own
   * "content is config, not code" note for why a raw hex value reaching a
   * `style` prop from outside `src/` is fine. */
  categoryColor: string;
}

/**
 * E7 (F-CMS-06) client island — the ONLY interactive piece of the preview
 * screen, and deliberately thin: `revealSequence`/`revealNextLetter`
 * (`src/lib/preview.ts`) own every bit of actual masking logic and are
 * unit-tested directly there (`test/preview.test.ts`); this component only
 * holds the current `RoundState` in `useState` and renders `WordBoard` — the
 * SAME component apps/web's `Play` screen renders — against it, the same way
 * `Play.tsx` does (`pulseEnabled={round.status === 'playing'}`,
 * `--category` set inline). cms has no `@testing-library/react` /jsdom
 * convention of its own (every existing `apps/cms/test/*.test.ts` exercises
 * server actions against a real pglite DB, `environment: 'node'`) — rather
 * than being the first cms component test with a parallel jsdom setup, this
 * island stays thin enough that the pure step-derivation logic underneath it
 * is what's actually load-bearing to get right, and that's what's tested.
 *
 * `startRound` runs once per mount (lazy `useState` initializer) — a fresh
 * preview always starts fully masked, matching a real round's start exactly.
 */
export function WordPreviewBoard({ word, categoryColor }: WordPreviewBoardProps): React.JSX.Element {
  const [round, setRound] = useState<RoundState>(() => startRound(word));
  // Constant for the whole preview session (the word never changes) — only
  // ever recomputed if `round.answer` itself changes, which it never does
  // once a round starts (guessing letters mutates `words`/`guessed`, not
  // `answer`).
  const totalLetters = useMemo(() => revealSequence(round.answer).length, [round.answer]);

  const revealedCount = round.guessed.length;
  const finished = round.status !== 'playing';
  const style = { '--category': categoryColor } as CSSProperties;

  return (
    <div className="wf-preview-board-wrap" style={style}>
      <WordBoard words={round.words} pulseEnabled={round.status === 'playing'} />
      <p className="wf-preview-status" role="status">
        {finished
          ? `Fully revealed (${totalLetters} of ${totalLetters} letters).`
          : `${revealedCount} of ${totalLetters} letters revealed.`}
      </p>
      <div className="wf-preview-controls">
        <button
          type="button"
          className="wf-button"
          onClick={() => setRound((current) => revealNextLetter(current))}
          disabled={finished}
        >
          Reveal next letter
        </button>
        <button type="button" className="wf-button-secondary" onClick={() => setRound(startRound(word))}>
          Reset preview
        </button>
      </div>
    </div>
  );
}
