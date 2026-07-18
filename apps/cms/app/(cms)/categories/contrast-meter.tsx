const HEX_6_RE = /^#[0-9A-Fa-f]{6}$/;

interface ContrastMeterProps {
  color: string;
  ratio: number;
  passes: boolean;
  minRatio: number;
}

/**
 * Live WCAG contrast readout shown under the color field — the client-side
 * half of the E2 "live contrast meter (blocks save)" requirement. Purely
 * advisory: `src/server/actions/categories.ts`'s `validateCategoryFields`
 * re-runs the exact same `contrastRatio` check server-side, so this can
 * never be the only thing standing between an invalid color and a save.
 */
export function ContrastMeter({ color, ratio, passes, minRatio }: ContrastMeterProps) {
  const swatchColor = HEX_6_RE.test(color) ? color : 'transparent';

  return (
    <p className={`wf-contrast-meter ${passes ? 'wf-contrast-pass' : 'wf-contrast-fail'}`} role="status">
      <span className="wf-swatch" style={{ background: swatchColor }} aria-hidden="true" />
      Contrast vs. background: {ratio.toFixed(2)}:1 —{' '}
      {passes ? 'passes WCAG AA' : `needs at least ${minRatio}:1`}
    </p>
  );
}
