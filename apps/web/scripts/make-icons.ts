/**
 * One-off PWA icon generator (G5). Not wired into any build step — run once
 * (`node --experimental-strip-types apps/web/scripts/make-icons.ts` from the
 * repo root, or `pnpm exec tsx scripts/make-icons.ts` from `apps/web`) and
 * commit its output: `public/icon.svg` (the source, and the manifest's
 * `any`-purpose vector icon) plus `public/icon-192.png` / `icon-512.png`
 * (the manifest's raster icons — some installers/OSes still require PNG).
 *
 * These are deliberately placeholder letterform icons — a gold "W" on the
 * Night background, both `@wordfall/design-tokens` colors
 * (`--wf-color-night` #20132B / `--wf-color-gold` #FFB627) — not hardcoded
 * duplicates of a hex that happens to match; K1 (a later, non-G task)
 * replaces these with real brand artwork.
 *
 * Uses Playwright's own bundled Chromium (already a devDependency via
 * `@playwright/test`, added this same task) to rasterize the SVG, rather
 * than pulling in a separate image-conversion dependency for a one-off,
 * rarely-rerun script.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NIGHT = '#20132B';
const GOLD = '#FFB627';
const SIZES = [192, 512] as const;

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(scriptDir, '../public');

function buildSvg(): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">',
    `  <rect width="512" height="512" rx="96" fill="${NIGHT}" />`,
    `  <text x="256" y="256" text-anchor="middle" dominant-baseline="central"`,
    `        font-family="Fredoka, 'Segoe UI', system-ui, sans-serif" font-weight="700"`,
    `        font-size="300" fill="${GOLD}">W</text>`,
    '</svg>',
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  mkdirSync(publicDir, { recursive: true });

  const svg = buildSvg();
  writeFileSync(path.join(publicDir, 'icon.svg'), svg, 'utf8');

  const browser = await chromium.launch();
  try {
    for (const size of SIZES) {
      const page = await browser.newPage({ viewport: { width: size, height: size } });
      await page.setContent(
        `<!doctype html><html><head><meta charset="utf-8" /><style>html,body{margin:0;padding:0;}svg{display:block;}</style></head><body>${svg.replace('viewBox="0 0 512 512"', `viewBox="0 0 512 512" width="${size}" height="${size}"`)}</body></html>`
      );
      const buffer = await page.locator('svg').screenshot({ omitBackground: false });
      const outPath = path.join(publicDir, `icon-${size}.png`);
      writeFileSync(outPath, buffer);
      console.log(`wrote ${outPath} (${buffer.byteLength} bytes)`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
