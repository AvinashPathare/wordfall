import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StyleSheet, View } from 'react-native';
import { useFonts } from 'expo-font';
import { Fredoka_500Medium, Fredoka_600SemiBold, Fredoka_700Bold } from '@expo-google-fonts/fredoka';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { parseSnapshot } from '@wordfall/content-client';
import { useContentSync } from '@wordfall/game-hooks';
import { tokens } from '@wordfall/design-tokens';
// JSON import of the committed seed pack (D8 plan) — resolveJsonModule is on
// (apps/mobile/tsconfig.json) and Metro handles JSON imports natively (see
// the H1 Metro/pnpm spike this composition root replaces). Mirrors
// apps/web/src/main.tsx's identical seed-loading step.
import seedJson from '@wordfall/content-client/seed/seed.json';
import { buildServices } from '../src/lib/composition';
import { setReduceMotionOverride } from '../src/lib/motion';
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

// H6 wiring (documented in src/lib/motion.ts): seed the session-level
// reduce-motion override from persisted settings at startup, so a
// previously-saved `reduceMotionOverride: true` takes effect without the
// user having to revisit Settings. Fire-and-forget by design — motion
// defaults to the OS preference until this resolves.
void services.settings
  .get()
  .then((s) => setReduceMotionOverride(s.reduceMotionOverride))
  .catch(() => {});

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

// Token font weights (tokens.font.fredoka.weights: [500, 600, 700];
// tokens.font.inter.weights: [400, 500, 600] — packages/design-tokens's
// tokens.json/tokens.rn.json) mapped one-to-one onto the
// `@expo-google-fonts/*` package's per-weight export names (its own fixed
// `${family}_${weight}${WeightLabel}` naming convention, e.g.
// `Fredoka_600SemiBold` — verified against the installed packages'
// `index.js`, not assumed). RN's `Text` `fontFamily` style needs the exact
// registered name per weight (unlike CSS, which can match one `font-family`
// across several `@font-face` weight declarations) — components reference
// these same literal strings directly in their `StyleSheet.create()` calls
// (e.g. `src/components/CategoryTile.tsx`'s tile name uses
// `'Fredoka_600SemiBold'`, matching web's `.name` class: Fredoka, weight
// 600).
const FONTS_TO_LOAD = {
  Fredoka_500Medium,
  Fredoka_600SemiBold,
  Fredoka_700Bold,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
};

/** Dark theme root view (Night bg) wrapping every screen. */
export default function RootLayout(): React.JSX.Element {
  const [fontsLoaded, fontError] = useFonts(FONTS_TO_LOAD);

  // Splash-blocking per the Expo idiom: hold the app's own content (not the
  // native launch splash — this task adds no dependency beyond the three
  // font packages, so `expo-splash-screen`'s `preventAutoHideAsync`/
  // `hideAsync` native-splash control isn't available here) until the fonts
  // are ready, so no screen ever flashes with a fallback system font first.
  // Never blocks forever on failure: `fontError` (rejected `loadAsync`) also
  // unblocks rendering — the app falls back to each `Text`'s default system
  // font rather than staying stuck on a blank screen forever.
  if (!fontsLoaded && !fontError) {
    return <View style={styles.root} />;
  }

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
