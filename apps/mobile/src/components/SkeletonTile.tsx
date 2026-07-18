import { StyleSheet, View } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

/**
 * Loading placeholder for one grid cell (H2) — mirrors
 * apps/web/src/components/SkeletonTile.tsx. Purely decorative: the grid
 * container itself carries `accessibilityState={{ busy: true }}`, so this
 * tile is hidden from assistive tech (`accessibilityElementsHidden` +
 * `importantForAccessibility="no-hide-descendants"`, the RN pair of
 * concepts) rather than announced as content.
 *
 * A static dimmed block, not an animated shimmer: the H global constraints
 * forbid Reanimated here (H3b's domain), and RN's built-in `Animated` loop
 * alternative risks leaving a scheduled `requestAnimationFrame` running
 * across test teardown (an open-handle/flakiness class of issue) for a
 * purely decorative effect — the brief explicitly allows either "RN Animated
 * opacity loop or a static dimmed block", and this picks the simpler, safer
 * one.
 */
export function SkeletonTile(): React.JSX.Element {
  return (
    <View
      style={styles.skeleton}
      testID="skeleton-tile"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

const styles = StyleSheet.create({
  skeleton: {
    flex: 1,
    minHeight: 110,
    margin: 8,
    borderRadius: 16,
    backgroundColor: tokens.color.panel,
    opacity: 0.5,
  },
});
