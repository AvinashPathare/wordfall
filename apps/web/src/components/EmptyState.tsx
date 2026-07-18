import styles from './EmptyState.module.css';

/** Friendly invite copy for a screen with zero items to show (G2; reused by later tasks). */
export function EmptyState(): React.JSX.Element {
  return (
    <div className={styles.emptyState}>
      <p className={styles.message}>No categories are available right now — check back soon for new word packs!</p>
    </div>
  );
}
