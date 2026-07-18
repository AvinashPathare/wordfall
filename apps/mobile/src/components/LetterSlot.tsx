import { StyleSheet, Text } from 'react-native';
import type { Cell } from '@wordfall/game-core';
import { tokens } from '@wordfall/design-tokens';

export interface LetterSlotProps {
  cell: Cell;
}

/**
 * A single board cell (§ WordBoard, mirrors apps/web's LetterSlot). Punct
 * cells (`-`/`'`) are pre-filled and unguessable, so they're always visible
 * but taken out of the a11y tree entirely — `accessibilityElementsHidden`
 * (iOS) + `importantForAccessibility="no-hide-descendants"` (Android) is
 * RN's two-platform equivalent of web's single `aria-hidden`. Unrevealed
 * letter cells render a visual mask ("_") but expose their own accessible
 * label — the mask glyph itself is never meaningful to a screen reader.
 */
export function LetterSlot({ cell }: LetterSlotProps): React.JSX.Element {
  if (cell.kind === 'punct') {
    return (
      <Text style={styles.slot} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {cell.char}
      </Text>
    );
  }

  if (cell.revealed) {
    return <Text style={[styles.slot, styles.revealed]}>{cell.char}</Text>;
  }

  return (
    <Text style={[styles.slot, styles.hidden]} accessibilityLabel="hidden letter">
      _
    </Text>
  );
}

const styles = StyleSheet.create({
  slot: {
    minWidth: 18,
    textAlign: 'center',
    fontSize: 22,
    fontWeight: '700',
    color: tokens.color.ink,
  },
  revealed: {},
  hidden: {
    opacity: 0.5,
  },
});
