import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// vitest's `root` is the package directory (apps/web) — see vite.config.ts —
// so this resolves the same way regardless of the cwd the test runner was
// invoked from.
const GLOBAL_CSS_PATH = resolve(__dirname, '../src/styles/global.css');

/**
 * Guards the G6/M3-4 design decision that the reduce-motion kill switch's
 * two arms — the OS `prefers-reduced-motion` media query and the in-app
 * `:root[data-reduce-motion='true']` override — stay byte-identical in
 * their declarations (see the comment above both rules in global.css: CSS
 * has no selector-level equivalent to a media feature, so they can't be
 * merged into one rule, but they must never drift apart). Mirrors this
 * codebase's other explicit byte-parity guards (e.g. the mobile/web
 * announcements.ts parity test) — a plain text-diff test, not a DOM
 * assertion, since jsdom doesn't evaluate `@media` queries at all.
 */
describe('global.css reduce-motion kill switch', () => {
  it('the media-query arm and the data-reduce-motion attribute arm declare identical properties', () => {
    const css = readFileSync(GLOBAL_CSS_PATH, 'utf-8');

    const mediaArm = css.match(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*\*::before,\s*\*::after \{([\s\S]*?)\}\s*\}/
    );
    const attrArm = css.match(
      /:root\[data-reduce-motion='true'\] \*,\s*:root\[data-reduce-motion='true'\] \*::before,\s*:root\[data-reduce-motion='true'\] \*::after \{([\s\S]*?)\}/
    );

    expect(mediaArm, 'media-query arm not found in global.css — selector text drifted from this test').not.toBeNull();
    expect(attrArm, 'data-reduce-motion arm not found in global.css — selector text drifted from this test').not.toBeNull();

    const normalize = (block: string) =>
      block
        .split(';')
        .map((decl) => decl.trim())
        .filter(Boolean)
        .sort();

    const mediaDeclarations = mediaArm?.[1] ?? '';
    const attrDeclarations = attrArm?.[1] ?? '';
    expect(normalize(mediaDeclarations)).toEqual(normalize(attrDeclarations));
  });
});
