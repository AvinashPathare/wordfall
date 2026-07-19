import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import type { RoundState } from '@wordfall/game-core';
import type { StatsStore } from '@wordfall/content-client';
import { tokens } from '@wordfall/design-tokens';
import { useMotion } from '../lib/motion';
import { usePendingAnimations } from '../lib/animation-pending';
import { ConfettiBurst } from './ConfettiBurst';
import { StreakBadge } from './StreakBadge';

export interface ResultOverlayProps {
  state: RoundState;
  onPlayAgain: () => void;
  onCategories: () => void;
  /** See `ConfettiBurst`'s own doc comment — threaded straight through. */
  categoryColor?: string | undefined;
  /**
   * H7's streak badge inputs — both optional so every existing caller that
   * predates H7 (this file's own `test/overlay.test.tsx`, which this task
   * does not touch) keeps rendering an empty `streak-badge-slot`, exactly as
   * that suite already asserts. `Play` (the only real caller) always passes
   * both.
   */
  stats?: StatsStore | undefined;
  categoryId?: string | undefined;
}

/** Gentle shake keyframe offsets (px, translateX) — symmetric, settling back to 0. */
const SHAKE_OFFSETS = [-6, 6, -3, 3, 0];

/**
 * Distinct letters of the answer never guessed (byte-for-byte port of
 * apps/web's `ResultOverlay` `missedLetters` — alphabetical, deduped; the
 * cells themselves carry no guess-order information, same rationale as
 * `WordBoard`'s own `summaryLabel`).
 */
function missedLetters(state: RoundState): string[] {
  return Array.from(
    new Set(
      state.words
        .flat()
        .filter((cell) => cell.kind === 'letter' && !cell.revealed)
        .map((cell) => cell.char)
    )
  ).sort();
}

/**
 * Win/lose result overlay (F-END-01..03 — mirrors apps/web's `ResultOverlay`;
 * ports its semantics, not its DOM specifics: RN `Modal` instead of a
 * `role="dialog"` `<div>`, no focus trap, no axe-core).
 *
 * **Mount gate (H4 ground truth — EFFECT-DRIVEN, not render-time-derived;
 * see the "one-render-early" fix below for why):** renders real content —
 * instead of `null` — only once local `visible` state flips `true`, which
 * an effect sets once `state.status !== 'playing'` AND
 * `usePendingAnimations().getCount() === 0`, subscribing directly to the
 * SAME `AnimationPendingProvider` H3b's `GallowsFigure` stroke draw-on and
 * `WordBoard`/`LetterSlot` reveal-cascade pops register into
 * (`app/play/[categoryId].tsx` wraps the whole round subtree, including
 * this component, in one shared provider instance) — so the overlay never
 * pops up mid gallows-stroke-draw or mid reveal-cascade. `Play` renders this
 * component UNCONDITIONALLY whenever a round exists (never gates the mount
 * itself) — this component owns its own visibility gate end-to-end, which
 * is what makes it directly unit-testable in isolation with a "fake
 * provider double" (`test/overlay.test.tsx`'s `Driver`) rather than needing
 * a full Play render with real timed animations. Resets for free once
 * `playAgain()` lands a fresh `'playing'` round (`packages/game-hooks`'s
 * `pick()` never sends `round` through an intermediate `null` — verified by
 * reading `use-game-round.ts` — so this component's own effect sees
 * `state.status !== 'playing'` flip to `false` and clears `visible`
 * immediately, no extra wiring needed).
 *
 * **The one-render-early bug this replaced (H4 review finding — this
 * component's OWN prior doc comment here used to (wrongly) claim it "can't
 * happen"):** a round-ending guess flips `state.status` and mounts fresh
 * `RevealedLetter`/`DrawOnStroke` instances in the SAME commit. Those
 * register with `usePendingAnimations()` from their own mount `useEffect`
 * — i.e. AFTER render, not during it. The OLD code computed
 * `visible = state.status !== 'playing' && count === 0` directly during
 * RENDER, reading `count` (context state) — which, on that exact commit,
 * still held its PRE-registration value (0), since the freshly-mounted
 * slots'/stroke's `begin()` calls hadn't run yet. Render saw a stale
 * "nothing pending" and returned the real Modal (+`ConfettiBurst` on wins)
 * for that one render; only the NEXT, corrective re-render (once `begin()`
 * actually landed and bumped `count`) unmounted it again until the real
 * animations finished. Self-healing, but a genuine one-frame mount/unmount
 * of a Modal (and confetti) on the NORMAL path of every single round end.
 * The fix moves the read into a `useEffect` and swaps `count` for
 * `getCount()` (`src/lib/animation-pending.tsx`'s synchronous ref-backed
 * counter): React runs a subtree's effects bottom-up, in render order,
 * before a later sibling's/ancestor's effects run — `game-area` (which
 * contains every `RevealedLetter`/`DrawOnStroke`) is declared BEFORE this
 * component in `RoundContent`'s JSX, so by the time control reaches this
 * component's own effect in that SAME commit, every fresh registration's
 * `begin()` has already synchronously bumped the ref `getCount()` reads.
 * The effect only ever WRITES `visible` after seeing the fully-settled,
 * up-to-the-commit count — never during the render that might still be
 * mid-registration. Covered by `test/overlay.test.tsx`'s "Driver calling
 * begin() while the round is already over, in the same render" case.
 *
 * **Announcement ownership (H4 ground truth — "pick ONE owner, document,
 * test there's exactly one call"):** deliberately does NOT call
 * `AccessibilityInfo.announceForAccessibility` anywhere in this file.
 * `Play`'s own `handleGuess` wrapper (H3b) already announces the round-end
 * string (`buildResultAnnouncement`) the instant the winning/losing guess
 * lands — well before this overlay's animation-settle gate even opens.
 * Announcing again here on mount would double-announce the same result;
 * Play owns the single announcement channel for a round's entire lifetime
 * (per-guess AND result), so this overlay stays purely visual/interactive.
 * Covered by `test/overlay.test.tsx`'s "announces the round result exactly
 * once" Play-integration test.
 *
 * **No `usePendingAnimations().begin()` anywhere in this file or
 * `ConfettiBurst` — deliberately.** This component (and everything it
 * renders: the entrance fade, the lose-variant shake, the win-variant
 * confetti) only ever READS the counter (`count`/`getCount()`) to decide
 * its own visibility; it never WRITES back into that same counter. If any
 * animation inside an already-mounted overlay also registered into the
 * counter, mounting would push the count 0 -> 1, which would immediately
 * fail this component's own gate on the very next settle, unmounting — and
 * thus cancelling — the just-started animation, dropping the count back to
 * 0, remounting, and repeating forever. Read-only is what breaks that
 * cycle.
 */
export function ResultOverlay({
  state,
  onPlayAgain,
  onCategories,
  categoryColor,
  stats,
  categoryId,
}: ResultOverlayProps): React.JSX.Element | null {
  const { count, getCount } = usePendingAnimations();
  const motion = useMotion();
  const won = state.status === 'won';
  const roundOver = state.status !== 'playing';

  // EFFECT-DRIVEN, not render-time-derived (H4 review fix — see this
  // component's own doc comment, "The one-render-early bug this replaced",
  // for the full mechanism). `count` stays a dependency purely to
  // re-trigger this effect on every registration/completion — the actual
  // READ inside the effect body is `getCount()` (the synchronous ref), not
  // `count` (the state that lags one commit behind on the round-ending
  // commit itself).
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!roundOver) {
      setVisible(false);
      return;
    }
    if (getCount() === 0) {
      setVisible(true);
    }
  }, [roundOver, count, getCount]);

  const opacity = useSharedValue(0);
  const shakeX = useSharedValue(0);

  useEffect(() => {
    if (!visible) {
      return;
    }

    if (motion.overlayDelay === 0) {
      // Zero-duration path (reduce-motion) — seeded straight at its resting
      // value, no withTiming call at all, same convention as H3b's
      // GallowsFigure/LetterSlot (see this component's own file comment for
      // why this never calls begin() either way).
      opacity.value = 1;
    } else {
      opacity.value = 0;
      opacity.value = withTiming(1, { duration: motion.overlayDelay });
    }

    if (!won && motion.transition > 0) {
      // Gentle shake (lose variant only), transform-only (translateX) —
      // never opacity/color, the same "distinct beyond color, motion never
      // substitutes for a static cue" discipline as KeyCap's wrong-key
      // dim+strike.
      const segment = motion.transition / SHAKE_OFFSETS.length;
      shakeX.value = withSequence(...SHAKE_OFFSETS.map((offset) => withTiming(offset, { duration: segment })));
    } else {
      shakeX.value = 0;
    }

    return () => {
      cancelAnimation(opacity);
      cancelAnimation(shakeX);
    };
    // visible/won only — see this component's own doc comment for why this
    // effect deliberately never depends on (or calls) usePendingAnimations().
  }, [visible, won]);

  const panelAnimatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: shakeX.value }],
  }));

  if (!visible) {
    return null;
  }

  const missed = won ? [] : missedLetters(state);

  return (
    <Modal transparent visible animationType="none" onRequestClose={onCategories} testID="result-overlay">
      <View testID="result-overlay-shell" style={styles.overlay} accessibilityViewIsModal>
        {/* A SEPARATE sibling behind the panel, not a shared wrapper —
            `opacity` on a View also dims every descendant's rendering in RN
            (unlike web's independent backdrop `<div>` + `.panel` sibling
            pair), so the scrim and the panel must be two distinct Views:
            an `opacity`'d one here would otherwise wash out the panel's own
            text/buttons too. */}
        <View testID="result-overlay-backdrop" style={styles.backdrop} />
        <Animated.View testID="result-overlay-panel" style={[styles.panel, panelAnimatedStyle]}>
          <Text accessibilityRole="header" style={styles.heading}>
            {won ? 'You won!' : 'Out of lives'}
          </Text>
          <View style={styles.answer}>
            {state.words.map((group, groupIndex) => (
              <View key={groupIndex} style={styles.answerGroup}>
                {group.map((cell, cellIndex) => (
                  <Text
                    key={cellIndex}
                    style={[styles.answerChar, cell.kind === 'letter' && !cell.revealed ? styles.missed : null]}
                  >
                    {cell.char}
                  </Text>
                ))}
              </View>
            ))}
          </View>
          {!won ? (
            <Text style={styles.summary}>
              {missed.length > 0 ? `Missed letters: ${missed.join(', ')}` : 'No missed letters'}
            </Text>
          ) : null}
          {won ? (
            // H7's slot (H4 ground truth: "keep it empty — H7's job") — now
            // filled. `stats`/`categoryId` stay optional (see this
            // component's own prop doc comment), so the slot renders empty
            // whenever either is missing — the exact behavior
            // `test/overlay.test.tsx`'s pre-H7 suite already asserts.
            <View testID="streak-badge-slot">
              {stats && categoryId ? <StreakBadge stats={stats} categoryId={categoryId} /> : null}
            </View>
          ) : null}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Play again"
              style={styles.primary}
              onPress={onPlayAgain}
            >
              <Text style={styles.primaryLabel}>Play again</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Categories" style={styles.secondary} onPress={onCategories}>
              <Text style={styles.secondaryLabel}>Categories</Text>
            </Pressable>
          </View>
          {won ? <ConfettiBurst categoryColor={categoryColor} /> : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: tokens.color.night,
    // 85% opaque night-colored scrim — an `opacity` on a token-colored fill
    // rather than a hand-rolled rgba()/hex literal (§ global constraints:
    // "never hardcode a hex that exists as a token"), same intent as
    // apps/web's `color-mix(in srgb, var(--wf-color-night) 85%, transparent)`.
    // A dedicated absolutely-positioned View behind `panel` (see the JSX
    // comment above) — not shared with anything that needs to render at
    // full opacity.
    opacity: 0.85,
  },
  panel: {
    width: '100%',
    maxWidth: 420,
    padding: 24,
    borderRadius: 16,
    backgroundColor: tokens.color.panel,
    alignItems: 'center',
  },
  heading: {
    fontSize: 26,
    fontWeight: '700',
    color: tokens.color.ink,
    marginBottom: 8,
    textAlign: 'center',
  },
  answer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    marginBottom: 12,
  },
  answerGroup: {
    flexDirection: 'row',
    marginRight: 8,
    marginBottom: 4,
  },
  answerChar: {
    fontSize: 22,
    fontWeight: '700',
    color: tokens.color.ink,
    letterSpacing: 1,
  },
  // Distinct beyond color (§4 a11y, same principle as KeyCap's wrong-key dim
  // + strikethrough): the Wrong token color AND an underline, never color
  // alone.
  missed: {
    color: tokens.color.wrong,
    textDecorationLine: 'underline',
  },
  summary: {
    fontSize: 14,
    color: tokens.color.ink,
    marginBottom: 20,
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 12,
  },
  primary: {
    // >=44pt minimum touch target (H global constraints §4 a11y).
    minWidth: 160,
    minHeight: 44,
    paddingHorizontal: 24,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tokens.color.gold,
  },
  primaryLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: tokens.color.night,
  },
  secondary: {
    minWidth: 120,
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: tokens.color.ink,
  },
  secondaryLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: tokens.color.ink,
  },
});
