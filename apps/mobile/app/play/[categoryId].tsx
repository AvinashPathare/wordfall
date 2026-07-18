import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useGameRound } from '@wordfall/game-hooks';
import type { Category } from '@wordfall/content-client';
import { tokens } from '@wordfall/design-tokens';
import { useServices } from '../../src/lib/services';
import { markRoundCompleted } from '../../src/lib/returning';
import { WordBoard } from '../../src/components/WordBoard';
import { Keyboard } from '../../src/components/Keyboard';
import { LivesHearts } from '../../src/components/LivesHearts';
import { HintLine } from '../../src/components/HintLine';

/**
 * Gameplay screen (H3a: board/keyboard/lives/hint + Play wiring — mirrors
 * apps/web's G3a `Play.tsx`, minus the pieces later mobile tasks own: H3b
 * adds the gallows figure, reveal-cascade stagger and a11y guess/result
 * announcements (`AccessibilityInfo.announceForAccessibility`), H4 adds the
 * result overlay. Layout, top to bottom: a thin category-color accent
 * stripe, lives + hint, the word board, then the on-screen keyboard. All
 * game state flows through `useGameRound` (§3 frozen contract) — this
 * screen owns only view-local concerns:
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
 *
 * Deliberately NOT included here (H3a's explicit scope, per the H global
 * constraints): any Reanimated API, `AccessibilityInfo.announceForAccessibility`-
 * style live announcements, and a physical-keyboard input path (mobile has
 * no equivalent to apps/web's `usePhysicalKeyboard` in this task's scope —
 * on-screen `Keyboard` presses are the only guess input for now).
 */
export default function Play(): React.JSX.Element {
  const { categoryId } = useLocalSearchParams<{ categoryId: string }>();
  const { repo, recent, stats, analytics, rand } = useServices();
  const router = useRouter();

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

  const category = categories?.find((entry) => entry.id === categoryId);
  const isE2E = process.env.EXPO_PUBLIC_E2E === '1';

  return (
    <View testID="play-screen" style={styles.container}>
      {category ? (
        <View testID="category-accent" style={[styles.accent, { backgroundColor: category.color }]} />
      ) : null}
      {round ? (
        <>
          <LivesHearts maxWrong={round.maxWrong} livesLeft={livesLeft} />
          <HintLine hint={hint} />
          <WordBoard words={round.words} />
          <Keyboard guessed={round.guessed} wrongGuesses={round.wrongGuesses} onGuess={guess} />
          {isE2E ? (
            <Text testID="e2e-answer" style={styles.e2eAnswer}>
              {round.answer}
            </Text>
          ) : null}
        </>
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
