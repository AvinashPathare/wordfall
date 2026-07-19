import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useGameRound } from '@wordfall/game-hooks';
import { guessLetter } from '@wordfall/game-core';
import type { Category } from '@wordfall/content-client';
import { useServices } from '../app/services';
import { markRoundCompleted } from '../lib/returning';
import { usePhysicalKeyboard } from '../lib/physical-keyboard';
import { buildGuessAnnouncement, buildResultAnnouncement } from '../lib/announcements';
import { whenAnimationsSettle } from '../lib/animations';
import { createSoundManager, type SoundManager } from '../lib/sound';
import { WordBoard } from '@wordfall/word-board';
import { Keyboard } from '../components/Keyboard';
import { LivesHearts } from '../components/LivesHearts';
import { HintLine } from '../components/HintLine';
import { RevealLetterButton } from '../components/RevealLetterButton';
import { GallowsFigure } from '../components/GallowsFigure';
import { ResultOverlay } from '../components/ResultOverlay';

/**
 * Gameplay screen (G3a board/keyboard/lives + G3b gallows/reveal cascade/
 * announcements + G7 hint/streak + G8 sound). Layout, top to bottom: lives +
 * hint + reveal-a-letter, the gallows figure, the word board, then the
 * on-screen keyboard. All game state flows through `useGameRound` (§3 frozen
 * contract) — this screen owns only view-local concerns:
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
 *  - Announcement ownership (G7 — mirrors apps/mobile's H7 ground truth):
 *    `handleGuess` below is no longer the ONLY thing that updates the shared
 *    `announcement` state — `RevealLetterButton` (`onAnnounce`) owns the
 *    narrow hint-reveal sliver of that same channel (and the result
 *    announcement when a hint itself ends the round; see that component's
 *    own doc comment for why). `handleGuess` still owns every announcement a
 *    GUESS produces, per-guess AND result alike — between the two callers,
 *    there is still exactly one announcement per round end, never two,
 *    regardless of whether a guess or a hint caused it.
 *  - G8's win/lose/key/correct/wrong sound cues: `soundManager` (one
 *    `SoundManager` per `Play` mount, lazily built — see `src/lib/sound.ts`'s
 *    own doc comment for why constructing it is cheap and doesn't itself
 *    touch `howler`) — `key`/`correct`/`wrong` fire from `handleGuess`
 *    (reusing the SAME `result` it already derives to announce, never
 *    re-deriving the outcome a second time), `win`/`lose` fire from the
 *    round-end effect below (centralized there, not duplicated in
 *    `handleGuess`, since a hint can also end a round — "exactly once,
 *    whatever the cause", same rationale as `markRoundCompleted()`).
 */
export function Play(): React.JSX.Element {
  const { categoryId } = useParams<{ categoryId: string }>();
  const { repo, recent, stats, settings, analytics, rand } = useServices();
  const navigate = useNavigate();

  // `exactOptionalPropertyTypes` (packages/config's shared tsconfig) treats
  // an object literal's `rand: undefined` as distinct from omitting the
  // `rand` key entirely — `services.rand` reads as `(() => number) |
  // undefined` (`Services`' own `rand?:` is optional), so it can't be passed
  // straight through to `UseGameRoundDeps`'s equally-optional `rand?:
  // () => number` without narrowing first. Branching here (rather than a
  // `... ?? {}` spread) lets TypeScript narrow `rand` to `() => number` in
  // the truthy branch and omit the key entirely in the other — mirrors
  // apps/mobile's identical `app/play/[categoryId].tsx` branch.
  const { round, livesLeft, hint, hintUsed, guess, useHint: revealHint, playAgain, abandon } = useGameRound(
    rand ? { repo, recent, stats, analytics, rand } : { repo, recent, stats, analytics },
    categoryId ?? ''
  );

  // G8: one `SoundManager` per `Play` mount (lazily built — see
  // `src/lib/sound.ts`'s own doc comment for why constructing it is cheap
  // and doesn't itself touch `howler`). `useServices()` doesn't carry a
  // shared instance across screens (that would need `services.tsx`/
  // `main.tsx` wiring, outside this task's file discipline) — a fresh
  // instance per Play mount is fine, since Play only mounts once per
  // category visit, and each instance independently re-derives its own
  // "sound enabled" / cached-Howl-object state from the same persisted
  // `settings` store either way.
  const soundManagerRef = useRef<SoundManager | null>(null);
  if (!soundManagerRef.current) {
    soundManagerRef.current = createSoundManager(settings);
  }
  const soundManager = soundManagerRef.current;

  const [categories, setCategories] = useState<Category[] | null>(null);
  const [pressedLetter, setPressedLetter] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [overlayVisible, setOverlayVisible] = useState(false);
  const boardAreaRef = useRef<HTMLDivElement>(null);
  const wasEndedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void repo
      .getCategories()
      .then((result) => {
        if (!cancelled) {
          setCategories(result);
        }
      })
      // Mirrors mobile's M3-1 fallback (M3 final review MIN-2): a rejected
      // read resolves to "no categories" (unknown-category redirect path)
      // instead of a forever-null hang + unhandled rejection.
      .catch(() => {
        if (!cancelled) {
          setCategories([]);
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

  // Round-end effect (`markRoundCompleted()`, extended by G8): fires exactly
  // once per round end, regardless of what actually ended it — a guess
  // (`handleGuess` below) or a hint (`RevealLetterButton`). Centralizing the
  // win/lose sound cue here (rather than duplicating it in both
  // `handleGuess` and the hint flow) is what makes "exactly once, whatever
  // the cause" hold for free, the same way it already does for
  // `markRoundCompleted()` — mirrors apps/mobile's identical effect (H8).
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
      soundManager.play(round.status === 'won' ? 'win' : 'lose');
    }
  }, [round, soundManager]);

  // ResultOverlay visibility gate (F-END-01..03, § G4): shown only once the
  // round has actually ended AND whenAnimationsSettle resolves on the board
  // area — never on a timeout — so the overlay never pops up mid reveal-
  // cascade or mid gallows-stroke-draw. `playAgain()` never sends `round`
  // through a null in-between state (packages/game-hooks/src/use-game-round.ts
  // — `pick()` only ever calls `setRound` once the fresh round is fully
  // resolved), so this same effect both raises the gate on a fresh end and
  // lowers it the moment a re-pick's new `playing` round lands, moving focus
  // off the (about to unmount) overlay onto the board area (tabIndex={-1}
  // below) since "Play again" itself won't exist to hold focus anymore.
  useEffect(() => {
    if (!round) {
      return;
    }

    if (round.status === 'playing') {
      if (wasEndedRef.current) {
        wasEndedRef.current = false;
        setOverlayVisible(false);
        boardAreaRef.current?.focus();
      }
      return;
    }

    wasEndedRef.current = true;
    let cancelled = false;
    const el = boardAreaRef.current;
    const settle = el ? whenAnimationsSettle(el) : Promise.resolve();
    void settle.then(() => {
      if (!cancelled) {
        setOverlayVisible(true);
      }
    });
    return () => {
      cancelled = true;
    };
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
          // G8 reuses this SAME `result` for its own sound cues — never
          // re-derives the outcome a second time. `key` plays for every
          // accepted press (any non-`'ignored'` outcome); `correct`/`wrong`
          // layer on top once the outcome is known. win/lose are NOT fired
          // from here — see the `recordedRoundEndRef` effect above for why
          // those are centralized there instead (a hint can also end a
          // round, not just a guess) — mirrors apps/mobile's identical
          // `handleGuess` (H8).
          soundManager.play('key');
          if (result.outcome === 'correct') {
            soundManager.play('correct');
          } else if (result.outcome === 'wrong') {
            soundManager.play('wrong');
          }
        }
      }
      guess(letter);
    },
    [round, guess, soundManager]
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
          <RevealLetterButton round={round} hintUsed={hintUsed} onHint={revealHint} onAnnounce={setAnnouncement} />
          <div ref={boardAreaRef} tabIndex={-1} data-testid="board-area">
            <GallowsFigure wrongCount={round.wrongGuesses.length} />
            <WordBoard words={round.words} pulseEnabled={round.status === 'playing'} />
          </div>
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
          {overlayVisible && round.status !== 'playing' ? (
            <ResultOverlay
              state={round}
              onPlayAgain={playAgain}
              onCategories={() => navigate('/categories')}
              stats={stats}
              categoryId={categoryId ?? ''}
            />
          ) : null}
        </>
      ) : null}
    </main>
  );
}
