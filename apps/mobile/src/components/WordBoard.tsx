import { StyleSheet, View } from 'react-native';
import type { Cell } from '@wordfall/game-core';
import { LetterSlot } from './LetterSlot';

export interface WordBoardProps {
  words: Cell[][];
}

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
 */
export function WordBoard({ words }: WordBoardProps): React.JSX.Element {
  return (
    <View testID="word-board" accessible role="group" accessibilityLabel={summaryLabel(words)} style={styles.board}>
      {words.map((group, groupIndex) => (
        <View key={groupIndex} testID="word-group" style={styles.group}>
          {group.map((cell, cellIndex) => (
            <LetterSlot key={cellIndex} cell={cell} />
          ))}
        </View>
      ))}
    </View>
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
