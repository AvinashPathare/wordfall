import { StyleSheet, Text, View } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

/**
 * Friendly invite copy for a screen with zero items to show (H2; reused by
 * later tasks) — mirrors apps/web/src/components/EmptyState.tsx, same copy,
 * Inter body font (matches web's `.message`: Inter family, default weight).
 */
export function EmptyState(): React.JSX.Element {
  return (
    <View style={styles.container}>
      <Text style={styles.message}>No categories are available right now — check back soon for new word packs!</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    margin: 16,
    padding: 24,
    borderRadius: 16,
    backgroundColor: tokens.color.panel,
  },
  message: {
    fontFamily: 'Inter_400Regular',
    fontSize: 16,
    color: tokens.color.ink,
    textAlign: 'center',
  },
});
