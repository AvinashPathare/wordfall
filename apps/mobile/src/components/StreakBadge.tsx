import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import type { CategoryStats, StatsStore } from '@wordfall/content-client';
import { tokens } from '@wordfall/design-tokens';

export interface StreakBadgeProps {
  stats: StatsStore;
  categoryId: string;
}

/**
 * Win-streak badge (H7, F-END-04) — mounts into `ResultOverlay`'s
 * `testID="streak-badge-slot"` (H4 left it deliberately empty for this
 * task). Renders nothing while its `stats.get(categoryId)` read is
 * in-flight, then the exact `"Streak: 3 · Best: 7"` text once it resolves.
 *
 * **Timing.** `packages/game-hooks/src/use-game-round.ts`'s `guess()`/
 * `useHint()` both call `stats.record(categoryId, won)` synchronously,
 * inline, the instant a guess/hint ends the round — well before
 * `ResultOverlay`'s own animation-settle gate opens (its `visible` flips
 * only once every reveal-cascade/gallows-stroke pop registered in the same
 * commit has actually finished, per that component's own doc comment), and
 * `StreakBadge` only mounts once `ResultOverlay` is showing its win variant.
 * So by construction, `stats.record()` for THIS round has already been
 * called (and, in every realistic timing scenario, already resolved — it's
 * one or two `KeyValue` round-trips) by the time this component's own
 * effect calls `stats.get()`. Reading fresh on mount (rather than being
 * handed a value as a prop) is what makes that "by construction" claim hold
 * regardless of exactly how many microtask ticks `record()`'s own chained
 * awaits need — this component simply mounts after all of that has already
 * had real (animation-settle-gated) time to run.
 */
export function StreakBadge({ stats, categoryId }: StreakBadgeProps): React.JSX.Element | null {
  const [record, setRecord] = useState<CategoryStats | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRecord(null);
    void stats
      .get(categoryId)
      .then((result) => {
        if (!cancelled) {
          setRecord(result);
        }
      })
      // A rejected read leaves `record` at its already-`null` reset above —
      // this component already renders nothing while `record` is `null`
      // (see the check below), so a failed read simply hides the badge
      // rather than throwing into the win overlay it mounts inside.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [stats, categoryId]);

  if (!record) {
    return null;
  }

  const label = `Streak: ${record.streak} · Best: ${record.bestStreak}`;

  return (
    <Text accessibilityLabel={label} style={styles.badge}>
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  badge: {
    fontSize: 14,
    fontWeight: '600',
    color: tokens.color.gold,
    marginBottom: 12,
  },
});
