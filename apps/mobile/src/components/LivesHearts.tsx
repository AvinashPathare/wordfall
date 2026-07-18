import { StyleSheet, Text, View } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

export interface LivesHeartsProps {
  maxWrong: number;
  livesLeft: number;
}

/**
 * Lives remaining, as `maxWrong` hearts with `livesLeft` of them filled.
 * Mirrors apps/web's LivesHearts: the individual heart glyphs are
 * decorative, the whole group instead exposes one accessible "<livesLeft>
 * of <maxWrong> lives remaining" summary (`role="img"` — RN's ARIA-style
 * `role` prop normalizes `'image'`/`'img'` the same way; `'img'` is used
 * directly here, matching web's `role="img"` 1:1) via `accessible` +
 * `accessibilityLabel`, which also updates automatically for anyone using a
 * screen reader since it's the element's accessible name.
 */
export function LivesHearts({ maxWrong, livesLeft }: LivesHeartsProps): React.JSX.Element {
  const hearts = Array.from({ length: maxWrong }, (_, index) => index < livesLeft);

  return (
    <View
      accessible
      role="img"
      accessibilityLabel={`${livesLeft} of ${maxWrong} lives remaining`}
      style={styles.hearts}
    >
      {hearts.map((filled, index) => (
        <Text key={index} style={filled ? styles.filled : styles.empty}>
          ♥
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  hearts: {
    flexDirection: 'row',
    gap: 4,
  },
  filled: {
    color: tokens.color.wrong,
    fontSize: 22,
  },
  empty: {
    color: tokens.color.panel,
    fontSize: 22,
  },
});
