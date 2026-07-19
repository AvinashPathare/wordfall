import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { useGameRound } from '@wordfall/game-hooks';
import { guessLetter, type RoundState } from '@wordfall/game-core';
import type { Category, StatsStore } from '@wordfall/content-client';
import { tokens } from '@wordfall/design-tokens';
import { useServices } from '../../src/lib/services';
import { markRoundCompleted } from '../../src/lib/returning';
import { buildGuessAnnouncement, buildResultAnnouncement } from '../../src/lib/announcements';
import { isSimplifiedTier } from '../../src/lib/deviceTier';
import { AnimationPendingProvider, usePendingAnimations } from '../../src/lib/animation-pending';
import { createSoundManager, type SoundManager } from '../../src/lib/sound';
import { useHaptics, type HapticsController } from '../../src/lib/haptics';
import { WordBoard } from '../../src/components/WordBoard';
import { Keyboard } from '../../src/components/Keyboard';
import { LivesHearts } from '../../src/components/LivesHearts';
import { HintLine } from '../../src/components/HintLine';
import { RevealLetterButton } from '../../src/components/RevealLetterButton';
import { GallowsFigure } from '../../src/components/GallowsFigure';
import { ResultOverlay } from '../../src/components/ResultOverlay';

/**
 * Gameplay screen (H3a: board/keyboard/lives/hint + Play wiring; H3b adds
 * the gallows figure, reveal-cascade stagger, board pulse, and a11y
 * guess/result announcements; H4 adds the result overlay + confetti and
 * wires `playAgain` — mirrors apps/web's G3a+G3b+G4 `Play.tsx`). Layout, top
 * to bottom: a thin category-color accent stripe, lives + hint, the gallows
 * figure, the word board, then the on-screen keyboard. All game state flows
 * through `useGameRound` (§3 frozen contract) — this screen owns only
 * view-local concerns:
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
 *    pops all register into the SAME counter `ResultOverlay` reads.
 *  - `ResultOverlay` (H4, F-END-01..03): rendered UNCONDITIONALLY inside
 *    `RoundContent` below (a child of `AnimationPendingProvider`, not this
 *    top-level `Play` function itself — see `RoundContent`'s own doc
 *    comment for why that boundary matters) whenever a round exists;
 *    `ResultOverlay` owns its OWN mount gate end-to-end, EFFECT-DRIVEN off
 *    `round.status !== 'playing'` AND `usePendingAnimations().getCount() ===
 *    0` (see that component's own doc comment for why a render-time read of
 *    `count` was a real, if self-healing, one-render-early bug this fixed).
 *    "Play again" wires straight to `useGameRound`'s own `playAgain()`;
 *    "Categories" uses `router.replace` (NOT `push`) — a dead, already-
 *    finished round has no business staying reachable via the back stack,
 *    same rationale as the unknown-`:categoryId` redirect above.
 *  - Announcement ownership (H4 ground truth, corrected M3-1 — stale since
 *    H7): THIS screen's `handleGuess` wrapper (below) is no longer the ONLY
 *    caller of `AccessibilityInfo.announceForAccessibility` — `RevealLetterButton`
 *    (H7, `src/components/RevealLetterButton.tsx`) owns the narrow hint-reveal
 *    sliver of that same channel (and the result announcement when a hint
 *    itself ends the round; see that component's own doc comment for why).
 *    `handleGuess` still owns every announcement a GUESS produces, per-guess
 *    AND result alike; `ResultOverlay` deliberately never announces on its
 *    own mount (see that component's own doc comment) — so between the two
 *    callers, there is still exactly one announcement per round end, never
 *    two, regardless of whether a guess or a hint caused it.
 *  - Android TalkBack companion (H4 — RN has no focus-trap primitive;
 *    `ResultOverlay`'s own `accessibilityViewIsModal` handles iOS
 *    containment): while the overlay is showing, the still-mounted game
 *    area behind it is pulled out of the accessibility tree
 *    (`importantForAccessibility="no-hide-descendants"` +
 *    `accessibilityElementsHidden`) so TalkBack can't wander into dead
 *    board/keyboard content a sighted player can no longer interact with
 *    either (the Modal already blocks touch). This screen has no DOM-style
 *    focus to "return" once the overlay unmounts (unlike apps/web's
 *    `board-area` `tabIndex={-1}` + `.focus()` — RN has no equivalent
 *    imperative accessibility-focus API without a native view handle), so
 *    that part of the web parity is intentionally not attempted here.
 *
 * Deliberately NOT included here: a physical-keyboard input path (mobile
 * has no equivalent to apps/web's `usePhysicalKeyboard` — on-screen
 * `Keyboard` presses are the only guess input).
 */
export default function Play(): React.JSX.Element {
  const { categoryId } = useLocalSearchParams<{ categoryId: string }>();
  const { repo, recent, stats, settings, analytics, rand } = useServices();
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
  const {
    round,
    livesLeft,
    hint,
    hintUsed,
    guess,
    useHint: revealHint,
    playAgain,
    abandon,
  } = useGameRound(rand ? { repo, recent, stats, analytics, rand } : { repo, recent, stats, analytics }, categoryId ?? '');

  // H8: one `SoundManager`/haptics controller per Play mount (lazily built —
  // see `src/lib/sound.ts`'s own doc comment for why constructing it is
  // cheap and doesn't itself touch `expo-audio`). `useServices()` doesn't carry
  // a shared instance across screens (that would need `services.tsx`/
  // `_layout.tsx` wiring, outside this task's file discipline) — a fresh
  // instance per Play mount is fine, since Play only mounts once per
  // category visit, and each instance independently re-derives its own
  // "sound enabled" / cached-Sound-object state from the same persisted
  // `settings` store either way.
  const soundManagerRef = useRef<SoundManager | null>(null);
  if (!soundManagerRef.current) {
    soundManagerRef.current = createSoundManager(settings);
  }
  const soundManager = soundManagerRef.current;
  const haptics: HapticsController = useHaptics(settings);

  const [categories, setCategories] = useState<Category[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void repo
      .getCategories()
      .then((result) => {
        if (!cancelled) {
          setCategories(result);
        }
      })
      .catch(() => {
        // A rejected category lookup only affects the accent-stripe color
        // and the unknown-`:categoryId` check below (the round itself keeps
        // playing — that comes from `useGameRound`'s own, separate calls) —
        // routed into that SAME existing "no matching category" redirect
        // rather than a new error UI: an empty list can never `.some()`-match
        // any `categoryId`, so the effect below sends the player back to
        // `/categories`, which has its own real error state if the repo is
        // genuinely unreachable there too.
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

  // Round-end effect (H4's `markRoundCompleted()` call, extended by H8):
  // fires exactly once per round end, regardless of what actually ended it
  // — a guess (`handleGuess` below) or a hint (`RevealLetterButton`,
  // H7). Centralizing the win/lose sound cue + haptic tick here (rather
  // than duplicating them in both `handleGuess` and the hint flow) is what
  // makes "exactly once, whatever the cause" hold for free, the same way it
  // already does for `markRoundCompleted()`.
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
      const outcome = round.status === 'won' ? 'win' : 'lose';
      soundManager.play(outcome);
      haptics.tick(outcome);
    }
  }, [round, soundManager, haptics]);

  // Guess/result announcement wrapper (H3b — ports apps/web's Play.tsx
  // `handleGuess` exactly): `guessLetter` re-run here purely to *read* the
  // outcome `guess()` (below) is about to apply for real — see this
  // component's own doc comment for why re-running the pure function is
  // safe. `result.outcome !== 'ignored'` mirrors the same guard web's
  // `handleGuess` uses (a non-letter/already-handled input produces no
  // announcement). Routes to the per-guess builder while the round is still
  // `playing`, or the result builder once this guess ends it — never both.
  //
  // H8 reuses this SAME `result` for its own sound cues — never re-derives
  // the outcome a second time (ground truth: "reuse the existing outcome
  // derivation"). `key` plays for every accepted press (any non-`'ignored'`
  // outcome — a disabled `KeyCap` can't produce a duplicate press in
  // practice, but the check is harmless either way); `correct`/`wrong` layer
  // on top once the outcome is known; a `wrong` guess also gets a haptic
  // tick. win/lose sound+haptic are NOT fired from here — see the
  // `recordedRoundEndRef` effect above for why those are centralized there
  // instead (a hint can also end a round, not just a guess).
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
          soundManager.play('key');
          if (result.outcome === 'correct') {
            soundManager.play('correct');
          } else if (result.outcome === 'wrong') {
            soundManager.play('wrong');
            haptics.tick('wrong');
          }
        }
      }
      guess(letter);
    },
    [round, guess, soundManager, haptics]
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
          <RoundContent
            round={round}
            livesLeft={livesLeft}
            hint={hint}
            hintUsed={hintUsed}
            simplified={simplified}
            isE2E={isE2E}
            onGuess={handleGuess}
            onHint={revealHint}
            onPlayAgain={playAgain}
            onCategories={() => router.replace('/categories')}
            categoryColor={category?.color}
            stats={stats}
            categoryId={categoryId ?? ''}
          />
        </AnimationPendingProvider>
      ) : null}
    </View>
  );
}

interface RoundContentProps {
  round: RoundState;
  livesLeft: number;
  hint: string;
  hintUsed: boolean;
  simplified: boolean;
  isE2E: boolean;
  onGuess: (letter: string) => void;
  onHint: () => void;
  onPlayAgain: () => void;
  onCategories: () => void;
  categoryColor: string | undefined;
  stats: StatsStore;
  categoryId: string;
}

/**
 * The round's actual gameplay + result-overlay content — a CHILD of
 * `AnimationPendingProvider` (not inlined directly into `Play` above),
 * which is what lets it call `usePendingAnimations()` and see the REAL
 * combined count. `Play` itself can't do this: it's the component that
 * *instantiates* `<AnimationPendingProvider>` as an element, so a hook call
 * in `Play`'s own body would read the DEFAULT (no-provider) context value,
 * not the live one — context only flows to descendants, never back up to
 * the component that renders the provider. `overlayVisible` here is used
 * purely for the Android TalkBack companion (hiding the game area from the
 * accessibility tree while the overlay is open) — `ResultOverlay` itself
 * independently re-derives the same fact for its OWN mount gate. Both are
 * intentional duplicate *derivations* of one underlying source of truth
 * (the provider's synchronous counter), not duplicated STATE feeding off
 * each other — see below for why each needs its own effect rather than
 * sharing one boolean.
 *
 * **EFFECT-DRIVEN, not render-time-derived (H4 review fix — same root
 * cause and same fix shape as `ResultOverlay`'s own doc comment describes
 * in full).** The old code computed `overlayVisible = round.status !==
 * 'playing' && count === 0` directly during render. On the exact commit a
 * round-ending guess lands, that same commit freshly mounts
 * `RevealedLetter`/`DrawOnStroke` instances inside `game-area` below, whose
 * `begin()` registration runs from THEIR OWN mount effect — i.e. after this
 * component's render, not before it. Render-time `count` (context state)
 * was still its stale pre-registration value that commit, so `game-area`
 * got pulled out of the accessibility tree for one render even though nothing
 * had actually finished settling yet (and — before `ResultOverlay`'s own
 * fix — no overlay had actually replaced it there yet either). Fixed the
 * same way: an effect reads `getCount()` (the synchronous ref-backed
 * counter `src/lib/animation-pending.tsx` exposes) instead of the
 * render-time `count` state — since `game-area` (and everything inside it
 * that might register) is declared BEFORE this effect runs, every
 * same-commit `begin()` has already bumped the ref by the time this effect
 * calls `getCount()`.
 */
function RoundContent({
  round,
  livesLeft,
  hint,
  hintUsed,
  simplified,
  isE2E,
  onGuess,
  onHint,
  onPlayAgain,
  onCategories,
  categoryColor,
  stats,
  categoryId,
}: RoundContentProps): React.JSX.Element {
  const { count, getCount } = usePendingAnimations();
  const roundOver = round.status !== 'playing';
  const [overlayVisible, setOverlayVisible] = useState(false);

  useEffect(() => {
    if (!roundOver) {
      setOverlayVisible(false);
      return;
    }
    if (getCount() === 0) {
      setOverlayVisible(true);
    }
  }, [roundOver, count, getCount]);

  return (
    <>
      <View
        testID="game-area"
        style={styles.gameArea}
        accessibilityElementsHidden={overlayVisible}
        importantForAccessibility={overlayVisible ? 'no-hide-descendants' : 'auto'}
      >
        <LivesHearts maxWrong={round.maxWrong} livesLeft={livesLeft} />
        <HintLine hint={hint} />
        <RevealLetterButton round={round} hintUsed={hintUsed} onHint={onHint} />
        <GallowsFigure wrongCount={round.wrongGuesses.length} simplified={simplified} />
        <WordBoard words={round.words} pulseEnabled={round.status === 'playing'} />
        <Keyboard guessed={round.guessed} wrongGuesses={round.wrongGuesses} onGuess={onGuess} />
        {isE2E ? (
          <Text testID="e2e-answer" style={styles.e2eAnswer}>
            {round.answer}
          </Text>
        ) : null}
      </View>
      <ResultOverlay
        state={round}
        onPlayAgain={onPlayAgain}
        onCategories={onCategories}
        categoryColor={categoryColor}
        stats={stats}
        categoryId={categoryId}
      />
    </>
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
  // Was `container`'s own `gap`/`alignItems` before H4 (LivesHearts/
  // HintLine/GallowsFigure/WordBoard/Keyboard were direct children of
  // `AnimationPendingProvider`, itself invisible to Yoga's layout — a
  // context Provider renders no host node, so `container`'s flex styling
  // applied to its "flattened" children exactly as if there were no
  // provider in between). H4 needed a REAL host `View` around this same
  // content (the only way to apply `importantForAccessibility`/
  // `accessibilityElementsHidden` to the whole group without adding new
  // props to five components outside this task's file discipline) —
  // moving the same gap/alignItems here reproduces the identical spacing
  // one level down instead.
  gameArea: {
    alignItems: 'center',
    gap: 16,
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
