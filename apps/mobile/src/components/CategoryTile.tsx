import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Category } from '@wordfall/content-client';
import { tokens } from '@wordfall/design-tokens';

export interface CategoryTileProps {
  category: Category;
  onOpen: (categoryId: string) => void;
}

/**
 * One tile in the Categories grid (H2) — mirrors
 * apps/web/src/components/CategoryTile.tsx. The hue accent (border + glow)
 * is the category's own payload color (`category.color`), applied directly
 * as a per-tile style value — never a hardcoded hex — matching web's
 * `--category` custom-property approach adapted to RN's plain inline-style
 * model (no CSS custom properties on this platform).
 *
 * `accessibilityLabel={category.name}` is set explicitly rather than relying
 * on RN's accessible-name-from-children computation (less consistently
 * supported across RN versions than the DOM's), and the emoji glyph is
 * marked decorative (`importantForAccessibility="no"`) so it isn't
 * double-announced alongside the label.
 */
export function CategoryTile({ category, onOpen }: CategoryTileProps): React.JSX.Element {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={category.name}
      style={[styles.tile, { borderColor: category.color, shadowColor: category.color }]}
      onPress={() => onOpen(category.id)}
    >
      <View style={styles.content}>
        <Text style={styles.emoji} importantForAccessibility="no">
          {category.emoji}
        </Text>
        <Text style={styles.name}>{category.name}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    // ≥44pt hit target on both axes (a11y global constraint) — a grid tile
    // is comfortably larger than the minimum in practice, but the minimum
    // is asserted explicitly (test/categories.test.tsx).
    minHeight: 120,
    margin: 8,
    borderWidth: 2,
    borderRadius: 16,
    backgroundColor: tokens.color.panel,
    shadowOpacity: 0.6,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 16,
  },
  emoji: {
    fontSize: 36,
    lineHeight: 40,
  },
  name: {
    fontFamily: 'Fredoka_600SemiBold',
    fontSize: 16,
    color: tokens.color.ink,
    textAlign: 'center',
  },
});
