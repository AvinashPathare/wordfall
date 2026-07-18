import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import axe from 'axe-core';
import type { Cell } from '@wordfall/game-core';
import { WordBoard } from '../src/components/WordBoard';
import styles from '../src/components/WordBoard.module.css';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cssPath = path.join(__dirname, '../src/components/WordBoard.module.css');

function letterCell(char: string, revealed: boolean): Cell {
  return { char, kind: 'letter', revealed };
}

function punctCell(char: string): Cell {
  return { char, kind: 'punct', revealed: true };
}

describe('WordBoard', () => {
  it('renders one word-group container per group', () => {
    const words: Cell[][] = [
      [letterCell('C', true), letterCell('A', false), letterCell('T', false)],
      [letterCell('D', false), letterCell('O', false), letterCell('G', false)],
    ];

    render(<WordBoard words={words} />);

    expect(screen.getAllByTestId('word-group')).toHaveLength(2);
  });

  it('every word-group carries the `group` CSS-module class', () => {
    const words: Cell[][] = [[letterCell('C', true)], [letterCell('D', false)]];

    render(<WordBoard words={words} />);

    for (const group of screen.getAllByTestId('word-group')) {
      expect(group.className.split(' ')).toContain(styles.group);
    }
  });

  it('the `group` class is unbreakable: display: inline-flex; white-space: nowrap (F-PLAY-03)', () => {
    const css = readFileSync(cssPath, 'utf-8');
    const groupRule = css.slice(css.indexOf('.group'));
    expect(groupRule).toContain('display: inline-flex');
    expect(groupRule).toContain('white-space: nowrap');
  });

  it('the board container allows wrap between groups (flex-wrap: wrap)', () => {
    const css = readFileSync(cssPath, 'utf-8');
    expect(css).toContain('flex-wrap: wrap');
  });

  it('punct cells are pre-filled and marked aria-hidden', () => {
    const words: Cell[][] = [[letterCell('C', true), punctCell("'"), letterCell('S', true)]];

    const { container } = render(<WordBoard words={words} />);

    const hiddenNodes = Array.from(container.querySelectorAll('[aria-hidden="true"]'));
    expect(hiddenNodes.some((node) => node.textContent === "'")).toBe(true);
  });

  it('revealed letter cells show the char; unrevealed cells show a masked slot with an accessible label', () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false)]];

    render(<WordBoard words={words} />);

    expect(screen.getByText('C')).toBeInTheDocument();
    expect(screen.getByLabelText('hidden letter')).toBeInTheDocument();
  });

  it('board summary aria-label: "8 letters, 2 words, R revealed" for answer "STAR WARS" with R revealed', () => {
    // "STAR WARS" -> groups ["S","T","A","R"] and ["W","A","R","S"], only R revealed.
    const words: Cell[][] = [
      [letterCell('S', false), letterCell('T', false), letterCell('A', false), letterCell('R', true)],
      [letterCell('W', false), letterCell('A', false), letterCell('R', true), letterCell('S', false)],
    ];

    render(<WordBoard words={words} />);

    expect(screen.getByRole('group', { name: '8 letters, 2 words, R revealed' })).toBeInTheDocument();
  });

  it('board summary aria-label omits the revealed segment when nothing is revealed yet', () => {
    const words: Cell[][] = [[letterCell('C', false), letterCell('A', false), letterCell('T', false)]];

    render(<WordBoard words={words} />);

    expect(screen.getByRole('group', { name: '3 letters, 1 words' })).toBeInTheDocument();
  });

  it('is axe-clean', async () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', false)]];
    const { container } = render(<WordBoard words={words} />);

    const results = await axe.run(container);

    expect(results.violations).toEqual([]);
  });
});
