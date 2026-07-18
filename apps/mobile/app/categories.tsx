import { StyleSheet, Text, View } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

/**
 * Placeholder route (H1) — H2 replaces this with the real category grid
 * (`useCategories(repo)`, loading/error/empty/ready states, tiles). Kept as
 * its own file so H2 only ever touches this one file.
 */
export default function Categories(): React.JSX.Element {
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.heading}>
        Categories
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  heading: { fontSize: 28, fontWeight: '700', color: tokens.color.ink },
});
