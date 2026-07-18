import styles from './SkeletonTile.module.css';

/**
 * Loading placeholder for one grid cell (G2). Purely decorative — the grid
 * container itself carries `aria-busy="true"`, so this is hidden from
 * assistive tech rather than announced as content.
 */
export function SkeletonTile(): React.JSX.Element {
  return <div className={styles.skeleton} data-testid="skeleton-tile" aria-hidden="true" />;
}
