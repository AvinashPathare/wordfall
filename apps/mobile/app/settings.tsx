import { StyleSheet, Text, View } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

/**
 * Placeholder route (H1) — H6 replaces this with the real settings screen
 * (sound/haptics/reduce-motion toggles, reset stats, about section). Kept
 * as its own file so H6 only ever touches this one file.
 */
export default function Settings(): React.JSX.Element {
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.heading}>
        Settings
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  heading: { fontSize: 28, fontWeight: '700', color: tokens.color.ink },
});
