import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { useGameRound } from '@wordfall/game-hooks';
import { guessLetter } from '@wordfall/game-core';
import type { Category } from '@wordfall/content-client';
import { tokens } from '@wordfall/design-tokens';
import { useServices } from '../../src/lib/services';
import { markRoundCompleted } from '../../src/lib/returning';
import { buildGuessAnnouncement, buildResultAnnouncement } from '../../src/lib/announcements';
import { isSimplifiedTier } from '../../src/lib/deviceTier';
import { AnimationPendingProvider } from '../../src/lib/animation-pending';
import { WordBoard } from '../../src/components/WordBoard';
import { Keyboard } from '../../src/components/Keyboard';
import { LivesHearts } from '../../src/components/LivesHearts';
import { HintLine } from '../../src/components/HintLine';
import { GallowsFigure } from '../../src/components/GallowsFigure';

/**
 * Gameplay screen (H3a: board/keyboard/lives/hint + Play wiring; H3b adds
 * the gallows figure, reveal-cascade stagger, board pulse, and a11y
 * guess/result announcements — mirrors apps/web's G3a+G3b `Play.tsx`, minus
 * H4's result overlay). Layout, top to bottom: a thin category-color accent
 * stripe, lives + hint, the gallows figure, the word board, then the
 * on-screen keyboard. All game state flows through `useGameRound` (§3
 * frozen contract) — this screen owns only view-local concerns:
 *
 *  - The category lookup, for the accent stripe color. `useGameRound`
 *    doesn't expose the category (only `categoryId` in, round state out),
 *    so this screen reads it directly off the repo (allowed per the G3a/H3a
 *    brief) — `cancelled` guards the async `repo.getCategories()` the same
 *    way apps/web's Play does, so a fast unmount (or a `categoryId` change
 *    before it resolves) never calls `setCategories` after teardown.
 *  - The unknown-`:categoryId` redirect to `/categories` — `router.replace`
 *    (not `push`), so an invalid deep link doesn't leave a dead history
 *    entry behind.
 *  - Calling `markRoundCompleted()` once a round actually finishes (won or
 *    lost — "completed" just means "played at least one round to the end",
 *    matching Splash's F-SPL-03 reading).
 *  - Abandoning a still-playing round on unmount (F-PLAY-08) — `abandon()`
 *    itself already no-ops once the round has ended or there is none
 *    (packages/game-hooks/src/use-game-round.ts), so this can call it
 *    unconditionally from cleanup; `abandon` is referentially stable (a
 *    dependency-free `useCallback` in the hook), so this only ever fires on
 *    a genuine unmount.
 *  - The e2e-only `testID="e2e-answer"` seam
 *    (`process.env.EXPO_PUBLIC_E2E === '1'`, never in prod/store builds) —
 *    invisible (`height: 0`, `opacity: 0`) but NOT `display: 'none'`, since
 *    a Maestro e2e flow still needs to read its text content.
 *  - Guess/result announcements (H3b, § G3b's `handleGuess` wrapper ported
 *    1:1): `guessLetter` (§3 game-core, pure) is re-run here purely to
 *    *read* what `useGameRound`'s own `guess()` is about to compute — same
 *    inputs, same deterministic pure function, so it's guaranteed to agree
 *    with the hook's real state transition without diffing before/after
 *    hook state or waiting on a re-render. Delivered via
 *    `AccessibilityInfo.announceForAccessibility` — RN's imperative
 *    equivalent of web's `aria-live` region; there is no live-region
 *    `<Text role="status">` to render here.
 *  - The low-memory `simplified` gallows tier (`src/lib/deviceTier.ts`) —
 *    computed once per mount (`expo-device`'s `Device.totalMemory` doesn't
 *    change mid-session), not re-checked every render.
 *  - `AnimationPendingProvider` (H3b — H4's result overlay gates on this):
 *    one shared provider for the whole round-rendering subtree, so
 *    `GallowsFigure`'s stroke draw-on and `WordBoard`/`LetterSlot`'s reveal
 *    pops all register into the SAME counter H4 will read.
 *
 * Deliberately NOT included here (still H4's scope): the result overlay
 * itself, and a physical-keyboard input path (mobile has no equivalent to
 * apps/web's `usePhysicalKeyboard` — on-screen `Keyboard` presses are the
 * only guess input).
 */
export default function Play(): React.JSX.Element {
  const { categoryId } = useLocalSearchParams<{ categoryId: string }>();
  const { repo, recent, stats, analytics, rand } = useServices();
  const router = useRouter();
  const [simplified] = useState(() => isSimplifiedTier());

  // `exactOptionalPropertyTypes` (packages/config's shared tsconfig) treats
  // an object literal's `rand: undefined` as distinct from omitting the
  // `rand` key entirely — `services.rand` reads as `(() => number) |
  // undefined` (Services' own `rand?:` is optional), so it can't be passed
  // straight through to `UseGameRoundDeps`'s equally-optional `rand?:
  // () => number` without narrowing first. Branching here (rather than a
  // `... ?? {}` spread) lets TypeScript narrow `rand` to `() => number` in
  // the truthy branch and omit the key entirely in the other.
  const { round, livesLeft, hint, guess, abandon } = useGameRound(
    rand ? { repo, recent, stats, analytics, rand } : { repo, recent, stats, analytics },
    categoryId ?? ''
  );

  const [categories, setCategories] = useState<Category[] | null>(null);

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
      router.replace('/categories');
    }
  }, [categories, categoryId, router]);

  // `abandon` is referentially stable (packages/game-hooks/src/use-game-round.ts
  // wraps it in a dependency-free useCallback), so this cleanup only ever
  // fires on a real unmount, and only ever affects a round that is still
  // `playing` (abandon() itself guards that) — F-PLAY-08.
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

  // Guess/result announcement wrapper (H3b — ports apps/web's Play.tsx
  // `handleGuess` exactly): `guessLetter` re-run here purely to *read* the
  // outcome `guess()` (below) is about to apply for real — see this
  // component's own doc comment for why re-running the pure function is
  // safe. `result.outcome !== 'ignored'` mirrors the same guard web's
  // `handleGuess` uses (a non-letter/already-handled input produces no
  // announcement). Routes to the per-guess builder while the round is still
  // `playing`, or the result builder once this guess ends it — never both.
  const handleGuess = useCallback(
    (letter: string) => {
      const upper = letter.toUpperCase();
      if (round && round.status === 'playing') {
        const result = guessLetter(round, upper);
        if (result.outcome !== 'ignored') {
          const message =
            result.state.status === 'playing'
              ? buildGuessAnnouncement(result.outcome, upper, result.state)
              : buildResultAnnouncement(result.state);
          if (message) {
            AccessibilityInfo.announceForAccessibility(message);
          }
        }
      }
      guess(letter);
    },
    [round, guess]
  );

  const category = categories?.find((entry) => entry.id === categoryId);
  const isE2E = process.env.EXPO_PUBLIC_E2E === '1';

  return (
    <View testID="play-screen" style={styles.container}>
      {category ? (
        <View testID="category-accent" style={[styles.accent, { backgroundColor: category.color }]} />
      ) : null}
      {round ? (
        <AnimationPendingProvider>
          <LivesHearts maxWrong={round.maxWrong} livesLeft={livesLeft} />
          <HintLine hint={hint} />
          <GallowsFigure wrongCount={round.wrongGuesses.length} simplified={simplified} />
          <WordBoard words={round.words} pulseEnabled={round.status === 'playing'} />
          <Keyboard guessed={round.guessed} wrongGuesses={round.wrongGuesses} onGuess={handleGuess} />
          {isE2E ? (
            <Text testID="e2e-answer" style={styles.e2eAnswer}>
              {round.answer}
            </Text>
          ) : null}
        </AnimationPendingProvider>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: tokens.color.night,
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 16,
    alignItems: 'center',
  },
  accent: {
    alignSelf: 'stretch',
    height: 4,
  },
  // Invisible but present (H global constraints — the e2e seam must stay
  // readable by Maestro): height/opacity zeroed, deliberately NOT
  // `display: 'none'` (that would remove it from both the layout AND the
  // accessibility/text-query tree entirely).
  e2eAnswer: {
    height: 0,
    opacity: 0,
  },
});
