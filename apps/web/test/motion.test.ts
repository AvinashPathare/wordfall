import { afterEach, describe, expect, it } from 'vitest';
import { applyReduceMotionOverride } from '../src/lib/motion';

describe('applyReduceMotionOverride', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-reduce-motion');
  });

  it('enabled=true sets data-reduce-motion="true" on <html>', () => {
    applyReduceMotionOverride(true);

    expect(document.documentElement.getAttribute('data-reduce-motion')).toBe('true');
  });

  it('enabled=false removes the attribute entirely (not just falsy)', () => {
    document.documentElement.setAttribute('data-reduce-motion', 'true');

    applyReduceMotionOverride(false);

    expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(false);
  });

  it('is idempotent: calling twice with the same value leaves the same end state', () => {
    applyReduceMotionOverride(true);
    applyReduceMotionOverride(true);

    expect(document.documentElement.getAttribute('data-reduce-motion')).toBe('true');
  });
});
