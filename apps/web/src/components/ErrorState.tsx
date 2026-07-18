import styles from './ErrorState.module.css';

export interface ErrorStateProps {
  message: string;
  onRetry: () => void;
}

/** Shown when a screen's data load fails (G2; reused by later tasks). `role="alert"` so the failure is announced without extra wiring. */
export function ErrorState({ message, onRetry }: ErrorStateProps): React.JSX.Element {
  return (
    <div className={styles.errorState} role="alert">
      <p className={styles.message}>{message}</p>
      <button type="button" className={styles.retryButton} onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}
