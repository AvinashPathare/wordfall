import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StyleSheet, View } from 'react-native';
import { parseSnapshot } from '@wordfall/content-client';
import { useContentSync } from '@wordfall/game-hooks';
import { tokens } from '@wordfall/design-tokens';
// JSON import of the committed seed pack (D8 plan) — resolveJsonModule is on
// (apps/mobile/tsconfig.json) and Metro handles JSON imports natively (see
// the H1 Metro/pnpm spike this composition root replaces). Mirrors
// apps/web/src/main.tsx's identical seed-loading step.
import seedJson from '@wordfall/content-client/seed/seed.json';
import { buildServices } from '../src/lib/composition';
import { ServicesProvider, useServices } from '../src/lib/services';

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

// `buildServices()` (dependency wiring — src/lib/composition.ts) is called
// once here, at module scope (not inside the `RootLayout` component) — same
// reasoning as apps/web/src/main.tsx: this is the composition root, and
// these are long-lived singletons for the app's lifetime, not per-render
// values. `createMmkvLike()` (Step 2) already handles Expo Go vs. a native
// build transparently, so this code never has to know which one it got.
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
