import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import type { RoundState } from '@wordfall/game-core';
import { tokens } from '@wordfall/design-tokens';
import { useMotion } from '../lib/motion';
import { usePendingAnimations } from '../lib/animation-pending';
import { ConfettiBurst } from './ConfettiBurst';

export interface ResultOverlayProps {
  state: RoundState;
  onPlayAgain: () => void;
  onCategories: () => void;
  /** See `ConfettiBurst`'s own doc comment — threaded straight through. */
  categoryColor?: string | undefined;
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
 * **Mount gate (H4 ground truth):** renders real content — instead of
 * `null` — only once `state.status !== 'playing'` AND
 * `usePendingAnimations().count === 0`, subscribing directly to the SAME
 * `AnimationPendingProvider` H3b's `GallowsFigure` stroke draw-on and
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
 * reading `use-game-round.ts` — so this component's own `state.status`
 * check simply flips back to the early `null` return, no extra wiring
 * needed).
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
 * confetti) only ever READS `count` to decide its own early-return; it
 * never WRITES back into that same counter. If any animation inside an
 * already-mounted overlay also registered into the counter, mounting would
 * push `count` 0 -> 1, which would immediately fail this component's own
 * gate on the very next render (context update), unmounting — and thus
 * cancelling — the just-started animation, dropping `count` back to 0,
 * remounting, and repeating forever. Read-only is what breaks that cycle.
 */
export function ResultOverlay({ state, onPlayAgain, onCategories, categoryColor }: ResultOverlayProps): React.JSX.Element | null {
  const { count } = usePendingAnimations();
  const motion = useMotion();
  const won = state.status === 'won';
  const visible = state.status !== 'playing' && count === 0;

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
      <View style={styles.overlay} accessibilityViewIsModal>
        {/* A SEPARATE sibling behind the panel, not a shared wrapper —
            `opacity` on a View also dims every descendant's rendering in RN
            (unlike web's independent backdrop `<div>` + `.panel` sibling
            pair), so the scrim and the panel must be two distinct Views:
            an `opacity`'d one here would otherwise wash out the panel's own
            text/buttons too. */}
        <View testID="result-overlay-backdrop" style={styles.backdrop} />
        <Animated.View style={[styles.panel, panelAnimatedStyle]}>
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
            // H7's slot — deliberately kept empty here, not this task's job
            // (H4 ground truth: "keep it empty — H7's job").
            <View testID="streak-badge-slot" />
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
