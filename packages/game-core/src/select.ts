interface WordCandidate {
  id: string;
  text: string;
  enabled: boolean;
}

/**
 * Uniformly picks an enabled word, excluding a bounded window of the most
 * recently played ids so the same word doesn't repeat too soon.
 *
 * The exclusion window is `min(5, enabledCount - 1)` entries taken from the
 * END of `recentIds` (recentIds is ordered oldest -> newest, so "most recent"
 * means the last entries of the array). Trimming the window this way
 * guarantees at least one eligible candidate remains, even for small packs.
 */
export function pickWord(
  words: ReadonlyArray<{ id: string; text: string; enabled: boolean }>,
  recentIds: ReadonlyArray<string>,
  rand: () => number = Math.random
): { id: string; text: string } {
  const enabled: WordCandidate[] = words.filter((w) => w.enabled);
  if (enabled.length === 0) {
    throw new Error('pickWord: no enabled words to choose from');
  }

  const windowSize = Math.min(5, enabled.length - 1);
  const excluded = new Set(recentIds.slice(recentIds.length - windowSize));

  const pool = enabled.filter((w) => !excluded.has(w.id));

  const index = Math.floor(rand() * pool.length);
  const chosen = pool[index]!;
  return { id: chosen.id, text: chosen.text };
}
