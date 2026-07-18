import { describe, expect, it } from '@jest/globals';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import type { Cell } from '@wordfall/game-core';
import { WordBoard } from '../src/components/WordBoard';

function letterCell(char: string, revealed: boolean): Cell {
  return { char, kind: 'letter', revealed };
}

function punctCell(char: string): Cell {
  return { char, kind: 'punct', revealed: true };
}

/**
 * Flattens a RN style prop (object, array of objects, or a mix — RN never
 * gives components a *function* style at the rendered-host-element level;
 * `Pressable` resolves its function-style form internally before the
 * underlying host `View` ever sees it) into one plain object, mirroring
 * apps/mobile/test/splash.test.tsx's own flattening approach but via RN's
 * own `StyleSheet.flatten` instead of a hand-rolled `Object.assign` spread
 * (equivalent for this shape of input, less error-prone).
 */
function flattenStyle(style: unknown): Record<string, unknown> {
  return (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
}

// `@testing-library/react-native`'s own `render()` is `async` (v14+ — see
// dist/render.js: `async function render(...)`), so every call here must be
// awaited before `screen` is safe to query — otherwise `screen`'s bound
// queries throw "`render` function has not been called" (the same class of
// rough edge H1's report documents for `expo-router/testing-library`'s
// `renderRouter()`, which wraps this same underlying `render()`).
describe('WordBoard', () => {
  it('renders one word-group container per group', async () => {
    const words: Cell[][] = [
      [letterCell('C', true), letterCell('A', false), letterCell('T', false)],
      [letterCell('D', false), letterCell('O', false), letterCell('G', false)],
    ];

    await render(<WordBoard words={words} />);

    expect(screen.getAllByTestId('word-group')).toHaveLength(2);
  });

  it('board wrap structure (F-PLAY-03): outer board is flexWrap "wrap"; every group is an unbreakable flexDirection "row" (never wraps on its own)', async () => {
    const words: Cell[][] = [
      [letterCell('C', true), letterCell('A', false), letterCell('T', false)],
      [letterCell('D', false), letterCell('O', false), letterCell('G', false)],
    ];

    await render(<WordBoard words={words} />);

    const board = screen.getByTestId('word-board');
    const boardStyle = flattenStyle(board.props.style);
    expect(boardStyle.flexWrap).toBe('wrap');

    for (const group of screen.getAllByTestId('word-group')) {
      const groupStyle = flattenStyle(group.props.style);
      expect(groupStyle.flexDirection).toBe('row');
      expect(groupStyle.flexWrap).not.toBe('wrap');
    }
  });

  it('punct cells are pre-filled and taken out of the accessibility tree (accessibilityElementsHidden + importantForAccessibility="no-hide-descendants")', async () => {
    const words: Cell[][] = [[letterCell('C', true), punctCell("'"), letterCell('S', true)]];

    await render(<WordBoard words={words} />);

    // `includeHiddenElements: true` — the punct cell being findable ONLY
    // with this override *is* the proof it's genuinely hidden by default
    // (RNTL's queries exclude anything `accessibilityElementsHidden`/
    // `importantForAccessibility="no-hide-descendants"` unless explicitly
    // asked to include it — see helpers/find-all.js's `isHiddenFromAccessibility`
    // filter).
    const punct = screen.getByText("'", { includeHiddenElements: true });
    expect(punct.props.accessibilityElementsHidden).toBe(true);
    expect(punct.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('revealed letter cells show the char; unrevealed cells show a masked slot with its own accessible label', async () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false)]];

    await render(<WordBoard words={words} />);

    expect(screen.getByText('C')).toBeOnTheScreen();
    expect(screen.getByLabelText('hidden letter')).toBeOnTheScreen();
  });

  // Pinned verbatim (H global constraints / H3a brief): "8 letters, 2 words,
  // R revealed" for answer "STAR WARS" with only R revealed.
  it('board summary accessibilityLabel: "8 letters, 2 words, R revealed" for answer "STAR WARS" with only R revealed', async () => {
    const words: Cell[][] = [
      [letterCell('S', false), letterCell('T', false), letterCell('A', false), letterCell('R', true)],
      [letterCell('W', false), letterCell('A', false), letterCell('R', true), letterCell('S', false)],
    ];

    await render(<WordBoard words={words} />);

    expect(screen.getByRole('group', { name: '8 letters, 2 words, R revealed' })).toBeOnTheScreen();
  });

  it('board summary accessibilityLabel omits the revealed segment when nothing is revealed yet', async () => {
    const words: Cell[][] = [[letterCell('C', false), letterCell('A', false), letterCell('T', false)]];

    await render(<WordBoard words={words} />);

    expect(screen.getByRole('group', { name: '3 letters, 1 words' })).toBeOnTheScreen();
  });
});
