import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { tokens } from '@wordfall/design-tokens';
import type { Settings } from '@wordfall/content-client';
import { useServices } from '../src/lib/services';
import { setReduceMotionOverride } from '../src/lib/motion';
import { SettingRow } from '../src/components/SettingRow';

const PRIVACY_URL = 'https://wordfall.app/privacy';

type ToggleKey = 'sound' | 'haptics' | 'reduceMotionOverride';

/**
 * Real settings screen (H6), replacing H1's placeholder. Sound/haptics/
 * reduce-motion toggles persist through `SettingsStore` (H0, frozen); Reset
 * stats confirms via `Alert.alert` before calling `StatsStore.resetAll()`;
 * About shows the app version (`expo-constants`) plus static Privacy/
 * Licenses rows.
 *
 * **Concurrency (H0 review finding):** `KeyValueSettingsStore.set()` is a
 * whole-object read-modify-write — two overlapping `set()` calls (e.g. two
 * switches toggled in quick succession) can silently lose one of them, since
 * the second call's read happens before the first call's write lands. Every
 * `set()` this screen issues goes through `persist()` below, which chains
 * them onto one shared `queueRef` promise so they always run strictly one
 * after another, never overlapping, regardless of how close together the
 * user taps two different switches. Each switch is also disabled while its
 * own write is in flight, as a visible affordance (not load-bearing for
 * correctness — the queue alone already prevents the lost-update race; see
 * `test/settings.test.tsx`'s "concurrent toggle race" test, which fails
 * against a naive unserialized implementation and passes against this one).
 */
export default function SettingsScreen(): React.JSX.Element {
  const router = useRouter();
  const { settings, stats } = useServices();
  const [values, setValues] = useState<Settings | null>(null);
  const [pending, setPending] = useState<ReadonlySet<ToggleKey>>(new Set());
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;

    void settings.get().then((loaded) => {
      if (!cancelled) {
        setValues(loaded);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [settings]);

  const persist = useCallback(
    <K extends ToggleKey>(key: K, value: Settings[K]): Promise<void> => {
      const run = queueRef.current.then(() => settings.set(key, value));
      // Keep the shared chain alive even if this particular write rejects,
      // so a later queued write never gets stuck behind a failed one.
      queueRef.current = run.catch(() => undefined);
      return run;
    },
    [settings]
  );

  const handleToggle = useCallback(
    (key: ToggleKey) => (next: boolean) => {
      setValues((current) => (current ? { ...current, [key]: next } : current));
      setPending((current) => new Set(current).add(key));

      void persist(key, next)
        .then(() => {
          if (key === 'reduceMotionOverride') {
            setReduceMotionOverride(next);
          }
        })
        .finally(() => {
          setPending((current) => {
            const next2 = new Set(current);
            next2.delete(key);
            return next2;
          });
        });
    },
    [persist]
  );

  const handleResetStats = useCallback(() => {
    Alert.alert(
      'Reset stats?',
      "This clears every category's win/loss record and streaks. This can't be undone.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            void stats.resetAll();
          },
        },
      ]
    );
  }, [stats]);

  const handleOpenPrivacy = useCallback(() => {
    void Linking.openURL(PRIVACY_URL);
  }, []);

  const version = Constants.expoConfig?.version ?? 'unknown';

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.backButton}
          onPress={() => router.back()}
        >
          <Text style={styles.backGlyph}>{'‹'}</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.heading}>
          Settings
        </Text>
      </View>

      {values === null ? (
        <Text style={styles.loading}>Loading settings…</Text>
      ) : (
        <>
          <Text style={styles.sectionTitle}>Sound &amp; feel</Text>
          <SettingRow label="Sound" testID="setting-row-sound">
            <Switch
              accessibilityRole="switch"
              accessibilityLabel="Sound"
              value={values.sound}
              disabled={pending.has('sound')}
              onValueChange={handleToggle('sound')}
              trackColor={{ false: tokens.color.panel, true: tokens.color.gold }}
              thumbColor={tokens.color.ink}
            />
          </SettingRow>
          <SettingRow label="Haptics" testID="setting-row-haptics">
            <Switch
              accessibilityRole="switch"
              accessibilityLabel="Haptics"
              value={values.haptics}
              disabled={pending.has('haptics')}
              onValueChange={handleToggle('haptics')}
              trackColor={{ false: tokens.color.panel, true: tokens.color.gold }}
              thumbColor={tokens.color.ink}
            />
          </SettingRow>
          <SettingRow
            label="Reduce motion"
            description="Turns off animations, even if your device's own reduce-motion setting is off."
            testID="setting-row-reduce-motion"
          >
            <Switch
              accessibilityRole="switch"
              accessibilityLabel="Reduce motion"
              value={values.reduceMotionOverride}
              disabled={pending.has('reduceMotionOverride')}
              onValueChange={handleToggle('reduceMotionOverride')}
              trackColor={{ false: tokens.color.panel, true: tokens.color.gold }}
              thumbColor={tokens.color.ink}
            />
          </SettingRow>

          <Text style={styles.sectionTitle}>Stats</Text>
          <SettingRow label="Reset stats" onPress={handleResetStats} testID="setting-row-reset-stats" />

          <Text style={styles.sectionTitle}>About</Text>
          <SettingRow label="Version" description={version} testID="setting-row-version" />
          <SettingRow label="Privacy policy" onPress={handleOpenPrivacy} testID="setting-row-privacy" />
          <SettingRow
            label="Licenses"
            description="Open-source license list ships in a later release (K2)."
            testID="setting-row-licenses"
          />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: tokens.color.night },
  content: { paddingBottom: 32 },
  headerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 16, paddingBottom: 8, gap: 8 },
  backButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  backGlyph: { fontSize: 28, color: tokens.color.ink },
  heading: { fontSize: 24, fontWeight: '700', color: tokens.color.ink },
  loading: { color: tokens.color.ink, fontSize: 16, textAlign: 'center', marginTop: 32 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: tokens.color.ink,
    opacity: 0.6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 24,
    marginBottom: 4,
    paddingHorizontal: 20,
  },
});
