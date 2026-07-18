import { useEffect } from 'react';

export interface UsePhysicalKeyboardOptions {
  enabled: boolean;
}

/**
 * Wires the OS/physical keyboard to letter guesses (§4 a11y: full
 * physical-keyboard operability, not just on-screen taps). Ignores repeated
 * keydowns (holding a key down), modifier combos (ctrl/meta/alt — those are
 * OS/browser shortcuts, not letter guesses), and any key that isn't a single
 * A-Z letter. Listens on `window` so it works regardless of what currently
 * has focus. Inert (no listener attached at all) while `enabled` is false —
 * e.g. once a round has ended.
 */
export function usePhysicalKeyboard(onLetter: (letter: string) => void, options: UsePhysicalKeyboardOptions): void {
  const { enabled } = options;

  useEffect(() => {
    if (!enabled) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (!/^[a-zA-Z]$/.test(event.key)) {
        return;
      }
      onLetter(event.key.toUpperCase());
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onLetter, enabled]);
}
