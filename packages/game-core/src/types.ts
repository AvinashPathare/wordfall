export type RoundStatus = 'playing' | 'won' | 'lost';
export type GuessOutcome = 'correct' | 'wrong' | 'duplicate' | 'ignored';

export interface Cell {
  char: string;               // uppercase letter, '-' or '\''
  kind: 'letter' | 'punct';   // punct cells are pre-filled and unguessable
  revealed: boolean;
}

export interface RoundState {
  wordId: string;
  answer: string;             // normalized: uppercase, single internal spaces
  words: Cell[][];            // one group per space-separated word — UI wraps at group level, never inside
  guessed: string[];          // uppercase, guess order
  wrongGuesses: string[];
  maxWrong: number;
  status: RoundStatus;
}

export interface GuessResult { state: RoundState; outcome: GuessOutcome; }
