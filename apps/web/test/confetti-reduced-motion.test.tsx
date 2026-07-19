/**
 * M3 final review IMP-1: canvas-confetti is JS/rAF-driven, so the global-css
 * reduced-motion kill block (CSS animations/transitions only) can never reach
 * it — ConfettiImpl must gate itself on BOTH web arms. jsdom implements
 * neither real media queries nor matchMedia at all, so these tests cover the
 * attribute arm directly and the media arm via a stubbed matchMedia; the
 * production code guards `typeof window.matchMedia === 'function'` for
 * exactly this environment.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import confetti from 'canvas-confetti';
import ConfettiImpl from '../src/components/confetti-impl';

vi.mock('canvas-confetti', () => ({ default: Object.assign(vi.fn(), { reset: vi.fn() }) }));
const confettiMock = vi.mocked(confetti);

afterEach(() => {
  cleanup();
  confettiMock.mockClear();
  document.documentElement.removeAttribute('data-reduce-motion');
  Reflect.deleteProperty(window, 'matchMedia'); // restore jsdom's no-matchMedia state
});

type MatchMediaStub = (query: string) => { matches: boolean; media: string };

describe('ConfettiImpl reduced-motion gating (both web arms)', () => {
  it('fires normally with neither arm active', () => {
    render(<ConfettiImpl categoryColor="#FFB627" />);
    expect(confettiMock).toHaveBeenCalled();
  });

  it('fires nothing when the in-app override attribute is set', () => {
    document.documentElement.setAttribute('data-reduce-motion', 'true');
    render(<ConfettiImpl categoryColor="#FFB627" />);
    expect(confettiMock).not.toHaveBeenCalled();
  });

  it('fires nothing when the OS media query matches', () => {
    // jsdom has no matchMedia; stub only the API shape the gate reads.
    (window as unknown as { matchMedia: MatchMediaStub }).matchMedia = (query) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
    });
    render(<ConfettiImpl categoryColor="#FFB627" />);
    expect(confettiMock).not.toHaveBeenCalled();
  });
});
