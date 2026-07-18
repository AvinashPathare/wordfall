import { IdbKeyValue } from '@wordfall/content-client';

const RETURNING_KEY = 'wordfall:returning';
const COMPLETED_VALUE = '1';

// Lazily constructed, memoized singleton: `IdbKeyValue`'s default constructor
// opens (or lazily prepares to open) an IndexedDB database, which has no
// business happening at module-evaluation time (e.g. under Node/SSR-less
// tooling that imports this module without a `window`) — only on first
// actual read/write.
let keyValue: IdbKeyValue | null = null;
function store(): IdbKeyValue {
  if (!keyValue) {
    keyValue = new IdbKeyValue();
  }
  return keyValue;
}

/** Records that the player has finished at least one round (F-SPL-03). */
export async function markRoundCompleted(): Promise<void> {
  await store().set(RETURNING_KEY, COMPLETED_VALUE);
}

/** Whether `markRoundCompleted` has ever resolved on this device — Splash uses this to skip straight to `/categories` for returning players. */
export async function hasCompletedRound(): Promise<boolean> {
  const value = await store().get(RETURNING_KEY);
  return value === COMPLETED_VALUE;
}
