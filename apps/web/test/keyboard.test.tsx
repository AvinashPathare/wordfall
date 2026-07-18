import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { KeyCap } from '../src/components/KeyCap';
import { Keyboard } from '../src/components/Keyboard';
import keyCapStyles from '../src/components/KeyCap.module.css';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const keyCapCssPath = path.join(__dirname, '../src/components/KeyCap.module.css');

describe('KeyCap', () => {
  it('default state: "Letter A — not yet guessed", enabled, calls onPress(letter) on click', async () => {
    const user = userEvent.setup();
    const onPress = vi.fn();
    render(<KeyCap letter="A" state="default" onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Letter A — not yet guessed' });
    expect(button).toBeEnabled();

    await user.click(button);
    expect(onPress).toHaveBeenCalledWith('A');
  });

  it('correct state: "Letter A — correct", disabled, carries the correct styling class', () => {
    render(<KeyCap letter="A" state="correct" onPress={vi.fn()} />);

    const button = screen.getByRole('button', { name: 'Letter A — correct' });
    expect(button).toBeDisabled();
    expect(button.className.split(' ')).toContain(keyCapStyles.correct);
  });

  it('wrong state: "Letter A — wrong", disabled, dimmed AND struck-through (never color-only)', () => {
    render(<KeyCap letter="A" state="wrong" onPress={vi.fn()} />);

    const button = screen.getByRole('button', { name: 'Letter A — wrong' });
    expect(button).toBeDisabled();
    expect(button.className.split(' ')).toContain(keyCapStyles.wrong);
    expect(button.className.split(' ')).toContain(keyCapStyles.strike);

    const css = readFileSync(keyCapCssPath, 'utf-8');
    const strikeRule = css.slice(css.indexOf('.strike'));
    expect(strikeRule).toContain('text-decoration: line-through');
  });

  it('a disabled key does not call onPress when clicked (duplicate guess is a UI-level no-op)', async () => {
    const user = userEvent.setup();
    const onPress = vi.fn();
    render(<KeyCap letter="A" state="wrong" onPress={onPress} />);

    await user.click(screen.getByRole('button', { name: 'Letter A — wrong' }));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('meets the >=44px minimum touch target in the module CSS', () => {
    const css = readFileSync(keyCapCssPath, 'utf-8');
    expect(css).toContain('min-width: 44px');
    expect(css).toContain('min-height: 44px');
  });

  it('carries the keypress-animation class (90ms / scale token) on the key element', () => {
    render(<KeyCap letter="A" state="default" onPress={vi.fn()} />);
    const button = screen.getByRole('button');
    expect(button.className.split(' ')).toContain(keyCapStyles.key);

    const css = readFileSync(keyCapCssPath, 'utf-8');
    expect(css).toContain('var(--wf-motion-keypress)');
    expect(css).toContain('var(--wf-motion-keypress-scale)');
  });
});

describe('Keyboard', () => {
  it('renders all 26 letters A-Z', () => {
    render(<Keyboard guessed={[]} wrongGuesses={[]} onGuess={vi.fn()} />);

    for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      expect(screen.getByRole('button', { name: `Letter ${letter} — not yet guessed` })).toBeInTheDocument();
    }
  });

  it('derives tri-state from guessed/wrongGuesses', () => {
    render(<Keyboard guessed={['A', 'Z']} wrongGuesses={['Z']} onGuess={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Letter A — correct' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Letter Z — wrong' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Letter B — not yet guessed' })).toBeInTheDocument();
  });

  it('click on an unguessed key calls onGuess(letter)', async () => {
    const user = userEvent.setup();
    const onGuess = vi.fn();
    render(<Keyboard guessed={[]} wrongGuesses={[]} onGuess={onGuess} />);

    await user.click(screen.getByRole('button', { name: 'Letter Q — not yet guessed' }));
    expect(onGuess).toHaveBeenCalledWith('Q');
  });

  it('already-guessed keys are disabled (duplicate guess is a no-op at the UI layer)', async () => {
    const user = userEvent.setup();
    const onGuess = vi.fn();
    render(<Keyboard guessed={['A']} wrongGuesses={[]} onGuess={onGuess} />);

    const button = screen.getByRole('button', { name: 'Letter A — correct' });
    expect(button).toBeDisabled();

    await user.click(button);
    expect(onGuess).not.toHaveBeenCalled();
  });

  it('is axe-clean', async () => {
    const { container } = render(<Keyboard guessed={['A']} wrongGuesses={['Z']} onGuess={vi.fn()} />);

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});
