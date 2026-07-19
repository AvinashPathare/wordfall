/**
 * Hint-reveal announcement builder (G7, §4 a11y). Deliberately kept OUT of
 * `src/lib/announcements.ts` — that file is byte-parity with apps/mobile's
 * `src/lib/announcements.ts` (M3 ground truth: "strings must be
 * byte-identical"), and adding a web-only string there would break that
 * guarantee for every future diff against mobile's copy. Ported string-for-
 * string from apps/mobile's own `src/lib/hint-announcement.ts` (H7) — same
 * output, this platform's own doc comment (mobile delivers it via
 * `AccessibilityInfo.announceForAccessibility`; web delivers it through the
 * single shared `<p role="status" aria-live="polite">` region `Play.tsx`
 * already renders — see `RevealLetterButton.tsx`'s own doc comment for the
 * call site and why it owns this one extra sliver of that channel).
 */
export function buildHintAnnouncement(letter: string): string {
  return `Hint — ${letter} revealed`;
}
