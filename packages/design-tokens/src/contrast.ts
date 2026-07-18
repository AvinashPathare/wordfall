/**
 * WCAG 2.1 contrast ratio between two sRGB hex colors (§1.4.3 relative
 * luminance formula). Hand-written (not generated) and re-exported from the
 * package barrel — `@wordfall/design-tokens` owns it because it is the
 * single source of truth for the fixed chrome palette, and the CMS (task E2)
 * reuses it to validate content-color accessibility against Night.
 *
 * Accepts 6-digit `#RRGGBB` hex only, matching the exact hex format
 * `@wordfall/content-schema`'s `categorySchema.color` already enforces
 * upstream (`/^#[0-9A-Fa-f]{6}$/`) — there is no 3-digit/alpha variant used
 * anywhere else in this repo, so supporting them would be unused surface.
 */

const HEX_6_RE = /^#[0-9A-Fa-f]{6}$/;

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function parseHex(hex: string): Rgb {
  if (!HEX_6_RE.test(hex)) {
    throw new Error(`contrastRatio: expected a 6-digit #RRGGBB hex color, got "${hex}"`);
  }
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

// WCAG 2.1 §1.4.3: linearize a single sRGB channel (0-255) into 0-1 space.
function linearizeChannel(channel8Bit: number): number {
  const channel = channel8Bit / 255;
  return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
}

// WCAG 2.1 §1.4.3 relative luminance: L = 0.2126R + 0.7152G + 0.0722B.
function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHex(hex);
  return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b);
}

/**
 * WCAG 2.1 contrast ratio: `(L1 + 0.05) / (L2 + 0.05)`, where `L1` is the
 * lighter and `L2` the darker of the two colors' relative luminances.
 * Argument order does not matter. A ratio of 4.5 or higher passes WCAG AA
 * for normal text (§1.4.3).
 */
export function contrastRatio(hexA: string, hexB: string): number {
  const luminanceA = relativeLuminance(hexA);
  const luminanceB = relativeLuminance(hexB);
  const lighter = Math.max(luminanceA, luminanceB);
  const darker = Math.min(luminanceA, luminanceB);
  return (lighter + 0.05) / (darker + 0.05);
}
