import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useGameRound } from '@wordfall/game-hooks';
import { guessLetter } from '@wordfall/game-core';
import type { Category } from '@wordfall/content-client';
import { useServices } from '../app/services';
import { markRoundCompleted } from '../lib/returning';
import { usePhysicalKeyboard } from '../lib/physical-keyboard';
import { buildGuessAnnouncement, buildResultAnnouncement } from '../lib/announcements';
import { WordBoard } from '../components/WordBoard';
import { Keyboard } from '../components/Keyboard';
import { LivesHearts } from '../components/LivesHearts';
import { HintLine } from '../components/HintLine';
import { GallowsFigure } from '../components/GallowsFigure';

/**
 * Gameplay screen (G3a board/keyboard/lives + G3b gallows/reveal cascade/
 * announcements). Layout, top to bottom: lives + hint, the gallows figure,
 * the word board, then the on-screen keyboard. All game state flows through
 * `useGameRound` (§3 frozen contract) — this screen owns only view-local
 * concerns:
 *
 *  - The category lookup for the `--category` custom property. `useGameRound`
 *    doesn't expose the category (only `categoryId` in, round state out), so
 *    this screen reads it directly off the repo (allowed per the G3a brief).
 *  - The unknown-`:categoryId` redirect to `/categories`.
 *  - Calling `markRoundCompleted()` once a round actually finishes.
 *  - Abandoning a still-playing round on unmount (F-PLAY-08) — `abandon()`
 *    itself already no-ops once the round has ended or there is none, so
 *    this can call it unconditionally from cleanup.
 *  - The e2e-only `data-answer` seam (`VITE_E2E === '1'`, never in prod).
 *  - The single `aria-live="polite"` announcement region (§4 a11y) and the
 *    transient keypress `pressed` flash (folded G3a-review item) — both
 *    driven from one `handleGuess` wrapper so they see every guess
 *    regardless of which input path (on-screen click or physical keydown)
 *    produced it. `guessLetter` (§3 game-core, pure) is re-run here purely
 *    to *read* what the hook's own `guess()` is about to compute — same
 *    inputs, same deterministic pure function, so it's guaranteed to agree
 *    with the hook's real state transition without diffing before/after
 *    hook state or waiting on a re-render.
 */
export function Play(): React.JSX.Element {
  const { categoryId } = useParams<{ categoryId: string }>();
  const { repo, recent, stats, analytics } = useServices();
  const navigate = useNavigate();

  const { round, livesLeft, hint, guess, abandon } = useGameRound(
    { repo, recent, stats, analytics },
    categoryId ?? ''
  );

  const [categories, setCategories] = useState<Category[] | null>(null);
  const [pressedLetter, setPressedLetter] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    let cancelled = false;
    void repo.getCategories().then((result) => {
      if (!cancelled) {
        setCategories(result);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [repo]);

  useEffect(() => {
    if (categories && (!categoryId || !categories.some((category) => category.id === categoryId))) {
      navigate('/categories', { replace: true });
    }
  }, [categories, categoryId, navigate]);

  // `abandon` is referentially stable (packages/game-hooks/src/use-game-round.ts
  // wraps it in a dependency-free useCallback), so this cleanup only ever
  // fires on a real unmount, and only ever affects a round that is still
  // `playing` (abandon() itself guards that).
  useEffect(() => {
    return () => {
      abandon();
    };
  }, [abandon]);

  const recordedRoundEndRef = useRef(false);
  useEffect(() => {
    if (!round) {
      return;
    }
    if (round.status === 'playing') {
      recordedRoundEndRef.current = false;
      return;
    }
    if (!recordedRoundEndRef.current) {
      recordedRoundEndRef.current = true;
      void markRoundCompleted();
    }
  }, [round]);

  const handleGuess = useCallback(
    (letter: string) => {
      const upper = letter.toUpperCase();
      if (round && round.status === 'playing') {
        const result = guessLetter(round, upper);
        if (result.outcome !== 'ignored') {
          setPressedLetter(upper);
          setAnnouncement(
            result.state.status === 'playing'
              ? buildGuessAnnouncement(result.outcome, upper, result.state)
              : buildResultAnnouncement(result.state)
          );
        }
      }
      guess(letter);
    },
    [round, guess]
  );

  usePhysicalKeyboard(handleGuess, { enabled: round?.status === 'playing' });

  const category = categories?.find((entry) => entry.id === categoryId);
  const style: CSSProperties | undefined = category ? ({ '--category': category.color } as CSSProperties) : undefined;

  const isE2E = import.meta.env.VITE_E2E === '1';
  const answerProps: Record<string, string> = isE2E && round ? { 'data-answer': round.answer } : {};

  return (
    <main data-testid="play-screen" style={style} {...answerProps}>
      {round ? (
        <>
          <LivesHearts maxWrong={round.maxWrong} livesLeft={livesLeft} />
          <HintLine hint={hint} />
          <GallowsFigure wrongCount={round.wrongGuesses.length} />
          <WordBoard words={round.words} />
          <Keyboard
            guessed={round.guessed}
            wrongGuesses={round.wrongGuesses}
            onGuess={handleGuess}
            pressedLetter={pressedLetter}
            onPressedAnimationEnd={() => setPressedLetter(null)}
          />
          <p role="status" aria-live="polite">
            {announcement}
          </p>
        </>
      ) : null}
    </main>
  );
}
