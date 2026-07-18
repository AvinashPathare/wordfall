import { useCallback, useEffect, useRef, useState } from 'react';
import type { Analytics } from '@wordfall/analytics';
import type { ContentRepository, RecentWordsStore, StatsStore, Word } from '@wordfall/content-client';
import {
  guessLetter,
  pickWord,
  remainingLives,
  revealHintLetter,
  roundSummary,
  startRound,
  type RoundState,
} from '@wordfall/game-core';

export interface UseGameRoundDeps {
  repo: ContentRepository;
  recent: RecentWordsStore;
  stats: StatsStore;
  analytics: Analytics;
  rand?: () => number;
}

export interface UseGameRoundResult {
  round: RoundState | null;
  livesLeft: number;
  hint: string;
  hintUsed: boolean;
  guess(letter: string): void;
  useHint(): void;
  playAgain(): void;
  abandon(): void;
}

/**
 * Headless view-model for a single hangman-style round (§3.1 game-core +
 * §3.3 content-client + §3.4 analytics, wired together).
 *
 * Round-scoped state (`round`, `hint`, `hintUsed`) is materialized entirely
 * at pick time (game-core's `RoundState` is a self-contained value) and only
 * ever replaced by another pick — never re-derived from the repo mid-round.
 * That's what makes F-SYNC-05 hold for free: a `repo.sync()` completing
 * while a round is in progress swaps the repo's *internal* snapshot, but
 * since this hook never re-reads the repo until the next pick (mount,
 * `categoryId` change, or `playAgain()`), none of the state it exposes can
 * change out from under an in-progress round.
 */
export function useGameRound(deps: UseGameRoundDeps, categoryId: string): UseGameRoundResult {
  const { repo, recent, stats, analytics, rand } = deps;

  const [round, setRound] = useState<RoundState | null>(null);
  const [hintUsed, setHintUsed] = useState(false);

  const roundRef = useRef<RoundState | null>(null);
  const hintUsedRef = useRef(false);
  const startedAtRef = useRef(0);
  const currentWordRef = useRef<Word | null>(null);
  const pickTokenRef = useRef(0);
  const unmountedRef = useRef(false);

  // Latest-ref pattern for `rand`/`stats`/`analytics`: read through a ref
  // that's refreshed every render, rather than named directly in a
  // useCallback dependency array. `rand` in particular is a plausible thing
  // for a caller to pass as a fresh inline closure on every render (this
  // package's own tests do); if `pick` depended on it directly, its
  // identity would change every render, retriggering the mount/categoryId
  // effect below and causing a runaway re-pick loop. Keeping `pick`'s
  // identity tied only to `repo`/`recent`/`categoryId` — the inputs that
  // should genuinely trigger a new pick — avoids that regardless of how
  // stable the caller's `rand`/`stats`/`analytics` references are.
  const randRef = useRef(rand ?? Math.random);
  randRef.current = rand ?? Math.random;
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const analyticsRef = useRef(analytics);
  analyticsRef.current = analytics;

  /** Emits `round_end` (§3.4) for the given final state — always, regardless of why the round ended. */
  const trackRoundEnd = useCallback((state: RoundState) => {
    const endedAt = Date.now();
    const summary = roundSummary(state, { startedAt: startedAtRef.current, endedAt, hintUsed: hintUsedRef.current });
    analyticsRef.current.track({
      name: 'round_end',
      result: summary.result,
      wrongCount: summary.wrongCount,
      durationMs: summary.durationMs,
      hintUsed: summary.hintUsed,
    });
  }, []);

  const pick = useCallback(async () => {
    const token = ++pickTokenRef.current;
    try {
      const [snapshot, words, recentIds] = await Promise.all([
        repo.getSnapshot(),
        repo.getWords(categoryId),
        recent.get(categoryId),
      ]);

      if (unmountedRef.current || token !== pickTokenRef.current) {
        // Unmounted, or superseded by a newer pick (categoryId changed, or
        // playAgain()/the mount effect fired again before this one even
        // finished reading the repo) — bail before touching anything: no
        // recent.push, no round_start, no ref/state writes. Checked again
        // below since recent.push is itself an await boundary a newer pick
        // could land during.
        return;
      }

      // pickWord throws when `words` has zero enabled entries (bad category
      // id, or a category emptied by a sync landing between picks) — caught
      // below, alongside anything else this async body can throw/reject.
      const picked = pickWord(words, recentIds, randRef.current);
      await recent.push(categoryId, picked.id);

      if (unmountedRef.current || token !== pickTokenRef.current) {
        // Superseded (or unmounted) while persisting recency. The push
        // itself already happened and can't be undone — it's still an
        // accurate record that this word was drawn — but nothing past this
        // point (ref writes, round_start, state) may apply: a fresher pick
        // has already committed, or is about to.
        return;
      }

      const fullWord = words.find((word) => word.id === picked.id)!;
      const newRound = startRound(picked, { maxWrong: snapshot.config.maxWrong });

      currentWordRef.current = fullWord;
      startedAtRef.current = Date.now();
      hintUsedRef.current = false;
      roundRef.current = newRound;

      analyticsRef.current.track({ name: 'round_start', categoryId, wordId: picked.id, difficulty: fullWord.difficulty });

      setRound(newRound);
      setHintUsed(false);
    } catch {
      // No enabled words to pick from (or any other repo/store failure):
      // leave state exactly as it was — no round_start, no recent.push, no
      // stats effects — rather than let the rejection escape `void pick()`
      // as an unhandled rejection with `round` stuck at whatever it already
      // was (null on first mount).
    }
  }, [repo, recent, categoryId]);

  useEffect(() => {
    unmountedRef.current = false;
    void pick();
    return () => {
      unmountedRef.current = true;
    };
  }, [pick]);

  const guess = useCallback(
    (letter: string) => {
      const current = roundRef.current;
      if (!current || current.status !== 'playing') {
        return;
      }
      const result = guessLetter(current, letter);
      roundRef.current = result.state;
      setRound(result.state);
      if (result.state.status !== 'playing') {
        trackRoundEnd(result.state);
        void statsRef.current.record(categoryId, result.state.status === 'won');
      }
    },
    [trackRoundEnd, categoryId]
  );

  const useHint = useCallback(() => {
    const current = roundRef.current;
    if (!current || current.status !== 'playing') {
      return;
    }
    const wrongCountBefore = current.wrongGuesses.length;
    const result = revealHintLetter(current, randRef.current);
    if (result.outcome === 'ignored') {
      // No unrevealed letters left to reveal — no-op, no event.
      return;
    }
    roundRef.current = result.state;
    setRound(result.state);
    hintUsedRef.current = true;
    setHintUsed(true);

    const word = currentWordRef.current;
    if (word) {
      analyticsRef.current.track({ name: 'hint_used', categoryId, wordId: word.id, revealedAtWrongCount: wrongCountBefore });
    }

    if (result.state.status !== 'playing') {
      trackRoundEnd(result.state);
      void statsRef.current.record(categoryId, result.state.status === 'won');
    }
  }, [categoryId, trackRoundEnd]);

  const playAgain = useCallback(() => {
    void pick();
  }, [pick]);

  const abandon = useCallback(() => {
    const current = roundRef.current;
    if (!current || current.status !== 'playing') {
      // F-PLAY-08 only applies to a round that is actually active and
      // unfinished — nothing to abandon otherwise.
      return;
    }
    // Abandoning is not a win/loss outcome, so unlike guess()/useHint()
    // above, this deliberately does not call stats.record().
    trackRoundEnd(current);
    roundRef.current = null;
    setRound(null);
  }, [trackRoundEnd]);

  return {
    round,
    livesLeft: round === null ? 0 : remainingLives(round),
    hint: round === null ? '' : (currentWordRef.current?.hint ?? ''),
    hintUsed,
    guess,
    useHint,
    playAgain,
    abandon,
  };
}
