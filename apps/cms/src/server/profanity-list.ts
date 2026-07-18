/**
 * E5: custom additions layered on top of `obscenity`'s built-in
 * `englishDataset` preset (`src/server/validate-changeset.ts`'s profanity
 * gate). Its own tiny, dependency-free module so the word list is reviewable
 * and editable in one place without touching the validator's matching logic.
 *
 * Every term here is a synthetic placeholder invented for this repo's tests
 * (never a real slur or real profanity) — the real-world coverage comes
 * entirely from `obscenity`'s own `englishDataset`; this list exists only to
 * prove the "custom list" extension point actually works, in tests, without
 * committing genuine offensive language to the repository.
 */
export const CUSTOM_PROFANITY_TERMS: readonly string[] = ['zorblag', 'flimtrash', 'grimjammer'];
