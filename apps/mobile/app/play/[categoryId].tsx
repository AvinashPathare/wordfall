import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

/**
 * Placeholder route (H1) — H3a replaces this with the real gameplay screen
 * (`useGameRound`, board/keyboard/lives/hint), H3b adds gallows/cascade/
 * announcements, H4 the result overlay. Kept as its own file so those tasks
 * only ever touch this one file.
 */
export default function Play(): React.JSX.Element {
  const { categoryId } = useLocalSearchParams<{ categoryId: string }>();

  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.heading}>
        Play: {categoryId}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  heading: { fontSize: 28, fontWeight: '700', color: tokens.color.ink },
});
