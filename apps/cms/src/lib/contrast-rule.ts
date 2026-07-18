/**
 * The WCAG contrast floor a category `color` must clear against
 * `tokens.color.night` (the CMS's dark background) — shared, client-safe
 * source of truth for both halves of the "live contrast meter (blocks
 * save)" requirement: `src/server/actions/categories.ts`'s server-side
 * `validateCategoryFields` (the one that actually enforces it) and
 * `app/(cms)/categories/category-form.tsx`'s live client-side preview.
 *
 * Deliberately its own tiny, dependency-free module rather than living in
 * `src/server/actions/categories.ts` — that file also re-exports the real
 * Server Action wrappers (`createCategoryAction` et al.) from a
 * file-level-`'use server'` module (`category-server-actions.ts`) which, per
 * React's Server Functions rule, may only export async functions; a plain
 * numeric constant can't live there, and importing it from the
 * `getDefaultDb`/`drizzle`-importing `categories.ts` into a Client Component
 * would drag that whole server-only module into the browser bundle.
 */
export const MIN_CONTRAST_RATIO = 4.5;
