import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import type { Cell } from '@wordfall/game-core';
import { useMotion } from '../lib/motion';
import { LetterSlot } from './LetterSlot';

export interface WordBoardProps {
  words: Cell[][];
  /**
   * Gates the "one letter left" pulse independently of the letter count
   * itself (§ G4 review Fix 1b, pre-applied here per the H3b brief — "bake
   * the status gate in now"): a dead round has no business pulsing, so
   * `Play` passes `round.status === 'playing'`. Defaults to `true` so
   * `test/word-board.test.tsx` (H3a, outside this task's touched files)
   * keeps passing unmodified.
   */
  pulseEnabled?: boolean;
}

const REVEAL_STAGGER_MS = 40;
const AnimatedView = Animated.createAnimatedComponent(View);

/**
 * Summary label (§4 a11y): `"<n> letters, <m> words[, <X> revealed]"`.
 * `n` counts only `letter` cells (punct is pre-filled, not part of the
 * puzzle); the optional trailing segment lists the distinct revealed letters
 * (alphabetical — the cells themselves carry no guess-order information),
 * joined by ", ". Byte-for-byte the same builder as apps/web's WordBoard
 * (G3a) — pinned exactly, including the STAR WARS example in this file's
 * test.
 */
function summaryLabel(words: Cell[][]): string {
  const cells = words.flat();
  const letters = cells.filter((cell) => cell.kind === 'letter');
  const revealedLetters = Array.from(
    new Set(letters.filter((cell) => cell.revealed).map((cell) => cell.char))
  ).sort();

  const base = `${letters.length} letters, ${words.length} words`;
  return revealedLetters.length > 0 ? `${base}, ${revealedLetters.join(', ')} revealed` : base;
}

/**
 * Distinct unrevealed letters remaining (§ G3b/H3b, "one letter left").
 * Counts distinct *characters*, not cells — a letter occurring at several
 * still-hidden positions counts once. Byte-for-byte the same logic as
 * apps/web's WordBoard.
 */
function distinctUnrevealedLetterCount(words: Cell[][]): number {
  const unrevealed = new Set(
    words
      .flat()
      .filter((cell) => cell.kind === 'letter' && !cell.revealed)
      .map((cell) => cell.char)
  );
  return unrevealed.size;
}

/**
 * The hangman board (§3 game-core `RoundState.words`). Renders one
 * `word-group` container per space-separated word; each group is
 * unbreakable (F-PLAY-03 — the board wraps *between* groups, never inside
 * one): the outer board `View` is `flexWrap: 'wrap'`, while every group is
 * its own `flexDirection: 'row'` `View` that never wraps internally.
 *
 * Accessibility: the whole board collapses into ONE accessible element
 * (`accessible` + `role="group"` + `accessibilityLabel={summaryLabel}`) —
 * deliberately different from apps/web's DOM equivalent (`role="group"`
 * there does NOT hide the individual letter spans from a screen reader,
 * since ARIA groups don't collapse descendants). RN's `accessible` prop on a
 * View genuinely does collapse its subtree into one opaque focus stop for
 * VoiceOver/TalkBack — which is the *better* mobile UX here: swiping through
 * up to ~20 individually-labelled "hidden letter" cells on a touch screen
 * reader would be tedious and low-value, whereas one summary ("8 letters, 2
 * words, R revealed") says everything a player needs at a glance. The
 * individual `LetterSlot` a11y labels (`hidden letter`, revealed char) are
 * still rendered for structural/visual correctness and remain directly
 * testable (RNTL's queries don't model ancestor `accessible` collapsing —
 * only explicit hidden-flags), just not reachable as separate stops by a
 * real screen reader once nested under this collapsed board.
 *
 * Reveal cascade (§ G3b/H3b, ported from apps/web's identical ref-diff
 * approach): a single guess can reveal several cells at once (every
 * occurrence of the guessed letter). Each *newly* revealed cell — one that
 * wasn't revealed as of the previous render — gets a staggered
 * `revealDelayMs` (`orderIndex * 40ms`, board reading order) passed down to
 * `LetterSlot`, which uses it to delay that cell's one-shot pop animation.
 * `previousWordsRef` is only ever written by the effect below, which
 * commits *after* this render's JSX (including the cascade computation
 * right here) has already been produced — so during this render,
 * `previousWordsRef.current` still holds the *previous* commit's `words`,
 * exactly the "what was revealed before this guess landed" comparison
 * needed.
 *
 * Pulse (§ G3b/H3b, "one letter left"): the whole board scales
 * 1 -> 1.02 -> 1 on an infinite loop (transform-only, matching apps/web's
 * `board-pulse` CSS keyframe 1:1 — 900ms, `withRepeat(..., -1, true)`
 * auto-reverses back down without needing a separate `withSequence` leg)
 * whenever `pulseEnabled` AND exactly one distinct letter remains
 * unrevealed. Deliberately NEVER registers with `usePendingAnimations()`
 * (H3b ground truth) — it's infinite by design, so it would never
 * naturally "finish" and would permanently wedge H4's overlay gate above
 * 0. Reduce-motion (`motion.transition === 0`) skips the loop entirely
 * (scale pinned at 1, no oscillation) rather than running it at duration 0
 * (which would legitimately visually jitter every frame).
 */
export function WordBoard({ words, pulseEnabled = true }: WordBoardProps): React.JSX.Element {
  const previousWordsRef = useRef<Cell[][] | null>(null);
  const previous = previousWordsRef.current;

  let cascadeIndex = 0;
  const revealDelays: Array<Array<number | undefined>> = words.map((group, groupIndex) =>
    group.map((cell, cellIndex) => {
      if (cell.kind !== 'letter' || !cell.revealed) {
        return undefined;
      }
      const wasRevealed = previous?.[groupIndex]?.[cellIndex]?.revealed ?? false;
      if (wasRevealed) {
        return undefined;
      }
      const delay = cascadeIndex * REVEAL_STAGGER_MS;
      cascadeIndex += 1;
      return delay;
    })
  );

  useEffect(() => {
    previousWordsRef.current = words;
  });

  const motion = useMotion();
  const pulse = pulseEnabled && distinctUnrevealedLetterCount(words) === 1;
  const pulseScale = useSharedValue(1);

  useEffect(() => {
    if (pulse && motion.transition > 0) {
      pulseScale.value = withRepeat(withTiming(1.02, { duration: 450 }), -1, true);
    } else {
      pulseScale.value = 1;
    }
  }, [pulse, motion.transition, pulseScale]);

  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulseScale.value }] }));

  return (
    <AnimatedView
      testID="word-board"
      accessible
      role="group"
      accessibilityLabel={summaryLabel(words)}
      style={[styles.board, pulseStyle]}
    >
      {words.map((group, groupIndex) => (
        <View key={groupIndex} testID="word-group" style={styles.group}>
          {group.map((cell, cellIndex) => (
            <LetterSlot key={cellIndex} cell={cell} revealDelayMs={revealDelays[groupIndex]?.[cellIndex]} />
          ))}
        </View>
      ))}
    </AnimatedView>
  );
}

const styles = StyleSheet.create({
  board: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'center',
    columnGap: 12,
    rowGap: 16,
    padding: 8,
  },
  group: {
    flexDirection: 'row',
    columnGap: 4,
  },
});
