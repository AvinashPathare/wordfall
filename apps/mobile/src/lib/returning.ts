import { MmkvKeyValue } from '@wordfall/content-client';
import { createMmkvLike } from './storage';

const RETURNING_KEY = 'wordfall:returning';
const COMPLETED_VALUE = '1';

// Lazily constructed, memoized singleton — mirrors apps/web/src/lib/returning.ts's
// reasoning: `createMmkvLike()` (real MMKV, or the in-memory fallback under
// Expo Go) has no business running at module-evaluation time, only on first
// actual read/write. Deliberately its own independent instance rather than
// sharing the composition root's `MmkvKeyValue` (see `app/_layout.tsx`): the
// two never need to see each other's data (this is its own key namespace),
// so keeping them decoupled is simplest — same shape as web's two
// independent `IdbKeyValue()` instances.
let keyValue: MmkvKeyValue | null = null;
function store(): MmkvKeyValue {
  if (!keyValue) {
    keyValue = new MmkvKeyValue(createMmkvLike());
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
