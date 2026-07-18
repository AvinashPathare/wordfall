import type { RoundState } from './types';

export interface RoundSummary {
  result: 'won' | 'lost' | 'abandoned';
  wrongCount: number;
  durationMs: number;
  hintUsed: boolean;
}

const resultForStatus = (status: RoundState['status']): RoundSummary['result'] => {
  switch (status) {
    case 'won': return 'won';
    case 'lost': return 'lost';
    case 'playing': return 'abandoned';  // F-PLAY-08: leaving mid-round counts as abandoned
  }
};

export function roundSummary(
  state: RoundState,
  meta: { startedAt: number; endedAt: number; hintUsed: boolean },
): RoundSummary {
  return {
    result: resultForStatus(state.status),
    wrongCount: state.wrongGuesses.length,
    durationMs: Math.max(0, meta.endedAt - meta.startedAt),
    hintUsed: meta.hintUsed,
  };
}
