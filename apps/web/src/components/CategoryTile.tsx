import type { Category } from '@wordfall/content-client';
import styles from './CategoryTile.module.css';

export interface CategoryTileProps {
  category: Category;
  onOpen: (categoryId: string) => void;
}

/**
 * One tile in the Categories grid (G2). The hue accent (border + glow) is
 * the category's own payload color, carried as an inline `--category`
 * custom property so `CategoryTile.module.css` never hardcodes a per-
 * category hex (content is config, not code — apps/web's
 * `no-content-literals` lint rule also forbids literal category names/colors
 * in this file).
 */
export function CategoryTile({ category, onOpen }: CategoryTileProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={styles.tile}
      style={{ '--category': category.color } as React.CSSProperties}
      onClick={() => onOpen(category.id)}
    >
      <span className={styles.emoji} aria-hidden="true">
        {category.emoji}
      </span>
      <span className={styles.name}>{category.name}</span>
    </button>
  );
}
