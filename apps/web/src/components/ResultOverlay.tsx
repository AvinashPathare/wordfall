import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { RoundState } from '@wordfall/game-core';
import type { StatsStore } from '@wordfall/content-client';
import { ConfettiBurst } from './ConfettiBurst';
import { StreakBadge } from './StreakBadge';
import styles from './ResultOverlay.module.css';

export interface ResultOverlayProps {
  state: RoundState;
  onPlayAgain: () => void;
  onCategories: () => void;
  /**
   * G7's streak badge inputs — both optional so every existing caller that
   * predates G7 (this file's own `test/overlay.test.tsx`, which this task
   * does not touch) keeps rendering an empty `streak-badge-slot`, exactly as
   * that suite already asserts. `Play` (the only real caller) always passes
   * both — mirrors apps/mobile's identical `ResultOverlay` prop pair (H7).
   */
  stats?: StatsStore | undefined;
  categoryId?: string | undefined;
}

const FOCUSABLE_SELECTOR = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Distinct letters of the answer never guessed (§ G4 brief — cells with
 * `revealed: false`, `kind === 'letter'`), alphabetical (the cells
 * themselves carry no guess-order information, same rationale as
 * `WordBoard`'s own `summaryLabel`).
 */
function missedLetters(state: RoundState): string[] {
  return Array.from(
    new Set(
      state.words
        .flat()
        .filter((cell) => cell.kind === 'letter' && !cell.revealed)
        .map((cell) => cell.char)
    )
  ).sort();
}

/**
 * Win/lose result overlay (F-END-01..03). `Play` only ever mounts this once
 * `overlayVisible` is true — gated on `round.status !== 'playing'` AND
 * `whenAnimationsSettle` resolving (`src/lib/animations.ts`) — so this
 * component itself just renders the won/lost variant for whatever `state`
 * it's given (the `state.status === 'playing'` guard below is defensive
 * only, never expected to actually render in production).
 */
export function ResultOverlay({ state, onPlayAgain, onCategories, stats, categoryId }: ResultOverlayProps): React.JSX.Element | null {
  const dialogRef = useRef<HTMLDivElement>(null);
  const playAgainRef = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const [categoryColor, setCategoryColor] = useState<string | undefined>(undefined);

  const won = state.status === 'won';

  useEffect(() => {
    // Focus trap entry point (§4 a11y — "overlay focus-trapped, focus
    // starts on Play again").
    playAgainRef.current?.focus();

    // Category hue for the confetti burst (§ G4 — read at "burst time" off
    // the already-inherited `--category` custom property; in jsdom this is
    // always '', which ConfettiBurst/confetti-impl tolerate with a token
    // fallback). `ConfettiBurst` only ever mounts via a dynamic import that
    // resolves on a later microtask, so it always sees this state update,
    // never the initial `undefined`.
    const raw = dialogRef.current ? getComputedStyle(dialogRef.current).getPropertyValue('--category') : '';
    setCategoryColor(raw.trim() || undefined);

    // Own fade-in (§ global constraints — overlay-delay token as the
    // transition duration): flip from the mounted opacity:0 to opacity:1
    // so the CSS `transition` on `.panel` actually has something to
    // interpolate. This is cosmetic only — VISIBILITY (whether this
    // component is mounted at all) was already decided by Play's
    // whenAnimationsSettle gate before this component ever rendered.
    setVisible(true);
  }, []);

  if (state.status === 'playing') {
    return null;
  }

  const missed = won ? [] : missedLetters(state);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Tab' || !dialogRef.current) {
      return;
    }
    const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    if (focusable.length === 0) {
      return;
    }
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const panelClassName = [styles.panel, visible ? styles.panelVisible : null, !won ? styles.shake : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={styles.overlay}>
      <div className={styles.backdrop} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="result-overlay-heading"
        className={panelClassName}
        onKeyDown={handleKeyDown}
      >
        <h2 id="result-overlay-heading" className={styles.heading}>
          {won ? 'You won!' : 'Out of lives'}
        </h2>
        <p className={styles.answer}>
          {state.words.map((group, groupIndex) => (
            <span key={groupIndex} className={styles.answerGroup}>
              {group.map((cell, cellIndex) => (
                <span
                  key={cellIndex}
                  className={
                    cell.kind === 'letter' && !cell.revealed ? `${styles.answerChar} ${styles.missed}` : styles.answerChar
                  }
                >
                  {cell.char}
                </span>
              ))}
            </span>
          ))}
        </p>
        {!won ? (
          <p className={styles.summary}>{missed.length > 0 ? `Missed letters: ${missed.join(', ')}` : 'No missed letters'}</p>
        ) : null}
        {won ? (
          // G7's slot (§ G4 ground truth: "keep it empty — G7's job") — now
          // filled. `stats`/`categoryId` stay optional (see this
          // component's own prop doc comment), so the slot renders empty
          // whenever either is missing — the exact behavior
          // `test/overlay.test.tsx`'s pre-G7 suite already asserts.
          <div data-testid="streak-badge-slot">
            {stats && categoryId ? <StreakBadge stats={stats} categoryId={categoryId} /> : null}
          </div>
        ) : null}
        <div className={styles.actions}>
          <button type="button" ref={playAgainRef} className={styles.primary} onClick={onPlayAgain}>
            Play again
          </button>
          <button type="button" className={styles.secondary} onClick={onCategories}>
            Categories
          </button>
        </div>
        {won ? <ConfettiBurst categoryColor={categoryColor} /> : null}
      </div>
    </div>
  );
}
