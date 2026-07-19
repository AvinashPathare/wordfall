import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tokens } from '@wordfall/design-tokens';
import { hasCompletedRound } from '../src/lib/returning';

/**
 * Landing screen (F-SPL) — mirrors apps/web/src/screens/Splash.tsx. Brand +
 * Play button render immediately: content sync itself is already running in
 * the background via `<ContentSync/>`, mounted once at the composition root
 * (`app/_layout.tsx`), so Splash never blocks on it (F-SPL-02 / F-SYNC-03).
 *
 * Returning players (`hasCompletedRound()` resolves `true`) are sent on to
 * `/categories` via `router.push` — NOT `router.replace` — so the hardware/
 * gesture back action still returns here (F-SPL-03).
 */
export default function Splash(): React.JSX.Element {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;

    void hasCompletedRound()
      .then((returning) => {
        if (!cancelled && returning) {
          router.push('/categories');
        }
      })
      // A rejected read (e.g. a broken/unavailable store) is treated as "not
      // returning" — first-time-player Splash (brand + Play button) is
      // always a safe fallback; the alternative (leaving this permanently
      // unresolved) risks nothing, since `returning` staying false is
      // already this effect's own no-op path.
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.brand}>
        Wordfall
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Play"
        style={styles.playButton}
        onPress={() => router.push('/categories')}
      >
        <Text style={styles.playLabel}>Play</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 24 },
  brand: { fontSize: 40, fontWeight: '700', color: tokens.color.ink },
  playButton: {
    // ≥44pt hit target on both axes (a11y global constraint).
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 32,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: tokens.color.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playLabel: { fontSize: 18, fontWeight: '600', color: tokens.color.night },
});
