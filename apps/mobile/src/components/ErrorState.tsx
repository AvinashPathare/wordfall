import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

export interface ErrorStateProps {
  message: string;
  onRetry: () => void;
}

/**
 * Shown when a screen's data load fails (H2; reused by later tasks) —
 * mirrors apps/web/src/components/ErrorState.tsx. `accessibilityRole="alert"`
 * so the failure is announced without extra wiring (RN's `AccessibilityRole`
 * type includes `'alert'`, the platform's equivalent of the web's
 * `role="alert"`).
 *
 * Fonts: `Fredoka_600SemiBold` on the Retry button (matches web's
 * `.retryButton`: Fredoka family, font-weight 600) and `Inter_400Regular` on
 * the message body (matches web's `.message`: Inter family, default weight)
 * — see `app/_layout.tsx` for where those two weights get loaded via
 * `useFonts`.
 */
export function ErrorState({ message, onRetry }: ErrorStateProps): React.JSX.Element {
  return (
    <View style={styles.container} accessibilityRole="alert">
      <Text style={styles.message}>{message}</Text>
      <Pressable accessibilityRole="button" style={styles.retryButton} onPress={onRetry}>
        <Text style={styles.retryLabel}>Retry</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    margin: 16,
    padding: 24,
    borderRadius: 16,
    backgroundColor: tokens.color.panel,
    alignItems: 'center',
    gap: 16,
  },
  message: {
    fontFamily: 'Inter_400Regular',
    fontSize: 16,
    color: tokens.color.ink,
    textAlign: 'center',
  },
  retryButton: {
    minWidth: 120,
    minHeight: 44,
    paddingHorizontal: 28,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: tokens.color.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryLabel: {
    fontFamily: 'Fredoka_600SemiBold',
    fontSize: 16,
    color: tokens.color.night,
  },
});
