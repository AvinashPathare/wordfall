import { Link, useNavigate } from 'react-router';
import { useCategories } from '@wordfall/game-hooks';
import { useServices } from '../app/services';
import { CategoryTile } from '../components/CategoryTile';
import { SkeletonTile } from '../components/SkeletonTile';
import { ErrorState } from '../components/ErrorState';
import { EmptyState } from '../components/EmptyState';
import gridStyles from '../components/CategoryTile.module.css';
import styles from './Categories.module.css';

// Loading has no category count yet — a fixed placeholder count stands in
// for a typical grid until the real read resolves.
const SKELETON_COUNT = 6;

/**
 * The category grid (G2). Drives the real `useCategories(repo)` hook (C6)
 * over the repo from `useServices()` — loading/error/empty/ready states each
 * render a distinct, axe-clean subtree. Selecting a tile navigates to
 * `/play/:categoryId` (G3a's screen).
 */
export function Categories(): React.JSX.Element {
  const { repo } = useServices();
  const { state, categories, retry } = useCategories(repo);
  const navigate = useNavigate();

  return (
    <main>
      <div className={styles.headerRow}>
        <h1 className={styles.heading}>Categories</h1>
        {/* Settings entry point (G6/M3-4) — mirrors apps/mobile/app/categories.tsx's
            gear button/"Settings" label convention. */}
        <Link to="/settings" className={styles.settingsLink} aria-label="Settings">
          <span aria-hidden="true">⚙️</span>
        </Link>
      </div>
      {state === 'loading' && (
        <div className={gridStyles.grid} data-testid="categories-grid" aria-busy="true">
          {Array.from({ length: SKELETON_COUNT }, (_, index) => (
            <SkeletonTile key={index} />
          ))}
        </div>
      )}
      {state === 'error' && (
        <ErrorState message="Couldn't load categories. Check your connection and try again." onRetry={retry} />
      )}
      {state === 'empty' && <EmptyState />}
      {state === 'ready' && (
        <div className={gridStyles.grid} data-testid="categories-grid">
          {categories.map((category) => (
            <CategoryTile key={category.id} category={category} onOpen={(categoryId) => navigate(`/play/${categoryId}`)} />
          ))}
        </div>
      )}
    </main>
  );
}
