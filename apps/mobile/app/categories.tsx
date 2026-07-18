import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { tokens } from '@wordfall/design-tokens';
import { useCategories } from '@wordfall/game-hooks';
import type { Category } from '@wordfall/content-client';
import { useServices } from '../src/lib/services';
import { CategoryTile } from '../src/components/CategoryTile';
import { SkeletonTile } from '../src/components/SkeletonTile';
import { ErrorState } from '../src/components/ErrorState';
import { EmptyState } from '../src/components/EmptyState';

// Loading has no category count yet — a fixed placeholder count stands in
// for a typical grid until the real read resolves (mirrors
// apps/web/src/screens/Categories.tsx's SKELETON_COUNT).
const SKELETON_COUNT = 6;
const SKELETON_ITEMS: readonly number[] = Array.from({ length: SKELETON_COUNT }, (_, index) => index);

// Below this width, 2 columns fit comfortably; at/above it, 3 (brief's exact
// breakpoint).
const WIDE_BREAKPOINT = 600;

/**
 * The category grid (H2). Drives the real `useCategories(repo)` hook (from
 * `@wordfall/game-hooks`, the same shared hook the web app uses) over the
 * repo from `useServices()` — loading/error/empty/ready states each render a
 * distinct subtree. Selecting a tile navigates to `/play/:categoryId` (H3a's
 * screen).
 *
 * Settings entry: a plain header row with a gear button, not a
 * `<Stack.Screen>` header-right option. Chosen as the simplest thing that's
 * directly testable with RNTL (a `<Stack.Screen options={{headerRight}}>`
 * would still need to render through this exact component tree under test;
 * an in-screen row needs no extra harness) — documented per the brief's
 * explicit "choose the simplest that's testable" allowance for this specific
 * decision.
 */
export default function Categories(): React.JSX.Element {
  const { repo } = useServices();
  const { state, categories, retry } = useCategories(repo);
  const router = useRouter();
  const { width } = useWindowDimensions();
  const numColumns = width < WIDE_BREAKPOINT ? 2 : 3;

  const openCategory = useCallback((categoryId: string) => router.push(`/play/${categoryId}`), [router]);
  const renderSkeleton = useCallback(() => <SkeletonTile />, []);
  const renderTile = useCallback(
    ({ item }: { item: Category }) => <CategoryTile category={item} onOpen={openCategory} />,
    [openCategory]
  );

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={styles.heading}>
          Categories
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          style={styles.settingsButton}
          onPress={() => router.push('/settings')}
        >
          <Text style={styles.settingsIcon} importantForAccessibility="no">
            ⚙️
          </Text>
        </Pressable>
      </View>

      {state === 'loading' && (
        <FlatList
          key={`loading-${numColumns}`}
          testID="categories-grid"
          accessibilityState={{ busy: true }}
          data={SKELETON_ITEMS}
          numColumns={numColumns}
          keyExtractor={(item) => `skeleton-${item}`}
          columnWrapperStyle={styles.columnWrapper}
          contentContainerStyle={styles.gridContent}
          renderItem={renderSkeleton}
        />
      )}

      {state === 'error' && (
        <ErrorState message="Couldn't load categories. Check your connection and try again." onRetry={retry} />
      )}

      {state === 'empty' && <EmptyState />}

      {state === 'ready' && (
        // The `key` changing alongside `numColumns` is required by RN's
        // FlatList (H global constraints / brief): "Changing numColumns on
        // the fly is not supported... change the key prop" — without this,
        // FlatList throws when the window is resized (e.g. device rotation)
        // between renders of the *same* mounted list.
        <FlatList
          key={`ready-${numColumns}`}
          testID="categories-grid"
          data={categories}
          numColumns={numColumns}
          keyExtractor={(item) => item.id}
          columnWrapperStyle={styles.columnWrapper}
          contentContainerStyle={styles.gridContent}
          renderItem={renderTile}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  heading: {
    fontFamily: 'Fredoka_700Bold',
    fontSize: 28,
    color: tokens.color.ink,
  },
  settingsButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsIcon: { fontSize: 24 },
  gridContent: { padding: 8 },
  columnWrapper: { gap: 0 },
});
