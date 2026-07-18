import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StyleSheet, View } from 'react-native';
import {
  ApiContentRepository,
  KeyValueRecentWordsStore,
  KeyValueStatsStore,
  MmkvKeyValue,
  MmkvSnapshotStore,
  parseSnapshot,
  type ContentSnapshot,
} from '@wordfall/content-client';
import { useContentSync } from '@wordfall/game-hooks';
import { tokens } from '@wordfall/design-tokens';
// JSON import of the committed seed pack (D8 plan) — resolveJsonModule is on
// (apps/mobile/tsconfig.json) and Metro handles JSON imports natively (see
// the H1 Metro/pnpm spike this composition root replaces). Mirrors
// apps/web/src/main.tsx's identical seed-loading step.
import seedJson from '@wordfall/content-client/seed/seed.json';
import { createMmkvLike } from '../src/lib/storage';
import { NoopAnalytics } from '../src/lib/analytics';
import { KeyValueSettingsStore, ServicesProvider, useServices, type Services } from '../src/lib/services';

// The bundled seed must validate exactly like any snapshot the real content
// service could ever serve — a broken committed seed is a build-breaking
// bug, never something to fail silently on (dev *and* CI both catch this) —
// mirrors apps/web/src/main.tsx's identical loud-throw reasoning.
const seed = parseSnapshot(seedJson);
if (!seed) {
  throw new Error(
    '_layout: bundled seed (@wordfall/content-client/seed/seed.json) failed schema validation — the committed seed is broken'
  );
}

/**
 * Built once at module scope (not inside the `RootLayout` component) — same
 * reasoning as apps/web/src/main.tsx: this is the composition root, and
 * these are long-lived singletons for the app's lifetime, not per-render
 * values. `createMmkvLike()` (Step 2) already handles Expo Go vs. a native
 * build transparently, so this code never has to know which one it got.
 *
 * `seed` is a parameter (not read from the outer module scope directly)
 * so its non-null narrowing from the `if (!seed) throw` check below
 * survives into this function — TypeScript's control-flow narrowing of an
 * outer `const` doesn't carry into a separately-defined function body, only
 * into the arguments at its call site.
 */
function buildServices(seed: ContentSnapshot): Services {
  const mmkv = createMmkvLike();
  const keyValue = new MmkvKeyValue(mmkv);
  const contentBaseUrl = process.env.EXPO_PUBLIC_CONTENT_BASE_URL ?? '';
  // Passed as a plain (unbound) reference, not `fetch.bind(...)`: see
  // ApiContentRepository's own doc comment
  // (packages/content-client/src/api-repository.ts) on why it dispatches via
  // a detached call — binding here would be redundant, and calling it as a
  // bound *method* is exactly the case that trips a real `fetch`
  // implementation's receiver brand-check. Verified safe for this exact
  // pattern in Workstream G (apps/web/src/main.tsx uses the same call).
  const repo = new ApiContentRepository(contentBaseUrl, fetch, new MmkvSnapshotStore(mmkv), seed);

  const services: Services = {
    repo,
    recent: new KeyValueRecentWordsStore(keyValue),
    stats: new KeyValueStatsStore(keyValue),
    settings: new KeyValueSettingsStore(keyValue),
    analytics: new NoopAnalytics(),
  };

  // E2E seam (H global constraints — "active ONLY when
  // process.env.EXPO_PUBLIC_E2E === '1'; store/production builds never set
  // it"): `services.rand` stays `undefined` otherwise, so
  // `useGameRound`/`useHint` fall back to their own real `Math.random`.
  if (process.env.EXPO_PUBLIC_E2E === '1') {
    services.rand = () => 0;
  }

  return services;
}

const services = buildServices(seed);

/**
 * Mounted once here (not per-screen): starts the launch sync during Splash
 * without blocking its render (F-SPL-02 / F-SYNC-03) — mirrors
 * apps/web/src/app/sync.tsx's `<ContentSync/>`. Renders nothing.
 */
function ContentSync(): null {
  const { repo, analytics } = useServices();
  useContentSync(repo, analytics);
  return null;
}

/** Dark theme root view (Night bg) wrapping every screen. */
export default function RootLayout(): React.JSX.Element {
  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <ServicesProvider services={services}>
          <ContentSync />
          <View style={styles.root}>
            <StatusBar style="light" />
            <Stack screenOptions={{ headerShown: false, contentStyle: styles.root }} />
          </View>
        </ServicesProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  root: { flex: 1, backgroundColor: tokens.color.night },
});
