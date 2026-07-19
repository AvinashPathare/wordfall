/**
 * Hint-reveal announcement builder (H7, §4 a11y). Deliberately kept OUT of
 * `src/lib/announcements.ts` — that file is byte-parity with apps/web's
 * `src/lib/announcements.ts` (H3b ground truth: "strings must be
 * byte-identical"), and web has no hint feature yet to port from (web's own
 * G7 hint button, when it lands, ports this string in M3 — this mobile
 * build is ahead of web here). Adding a mobile-only string to the
 * byte-parity file would break that guarantee for every future diff against
 * web's copy.
 *
 * Delivered via the same channel as `buildGuessAnnouncement`/
 * `buildResultAnnouncement` (`AccessibilityInfo.announceForAccessibility`)
 * — see `src/components/RevealLetterButton.tsx`'s own doc comment for the
 * call site and why it owns this one extra sliver of that channel.
 */
export function buildHintAnnouncement(letter: string): string {
  return `Hint — ${letter} revealed`;
}
