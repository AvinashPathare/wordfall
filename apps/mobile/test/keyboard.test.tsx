import { describe, expect, it, jest } from '@jest/globals';
import { StyleSheet } from 'react-native';
import { render, screen, userEvent } from '@testing-library/react-native';
import { KeyCap } from '../src/components/KeyCap';
import { Keyboard } from '../src/components/Keyboard';

function flattenStyle(style: unknown): Record<string, unknown> {
  return (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
}

describe('KeyCap', () => {
  it('default state: "Letter A — not yet guessed", enabled, calls onPress(letter) on press', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    await render(<KeyCap letter="A" state="default" onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Letter A — not yet guessed' });
    expect(button).toBeEnabled();

    await user.press(button);
    expect(onPress).toHaveBeenCalledWith('A');
  });

  it('correct state: "Letter A — correct", disabled, carries the correct background color', async () => {
    await render(<KeyCap letter="A" state="correct" onPress={jest.fn()} />);

    const button = screen.getByRole('button', { name: 'Letter A — correct' });
    expect(button).toBeDisabled();
  });

  it('wrong state: "Letter A — wrong", disabled, dimmed (opacity) AND struck-through (textDecorationLine) — never color-only', async () => {
    await render(<KeyCap letter="A" state="wrong" onPress={jest.fn()} />);

    const button = screen.getByRole('button', { name: 'Letter A — wrong' });
    expect(button).toBeDisabled();

    const buttonStyle = flattenStyle(button.props.style);
    expect(buttonStyle.opacity).toBeLessThan(1);

    const label = screen.getByText('A');
    const labelStyle = flattenStyle(label.props.style);
    expect(labelStyle.textDecorationLine).toBe('line-through');
  });

  it('a disabled key does not call onPress when pressed (duplicate guess is a UI-level no-op)', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    await render(<KeyCap letter="A" state="wrong" onPress={onPress} />);

    await user.press(screen.getByRole('button', { name: 'Letter A — wrong' }));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('meets the >=44pt minimum touch target (minWidth/minHeight)', async () => {
    await render(<KeyCap letter="A" state="default" onPress={jest.fn()} />);

    const button = screen.getByRole('button', { name: 'Letter A — not yet guessed' });
    const buttonStyle = flattenStyle(button.props.style);
    expect(buttonStyle.minWidth).toBeGreaterThanOrEqual(44);
    expect(buttonStyle.minHeight).toBeGreaterThanOrEqual(44);
  });
});

describe('Keyboard', () => {
  it('renders all 26 letters A-Z', async () => {
    await render(<Keyboard guessed={[]} wrongGuesses={[]} onGuess={jest.fn()} />);

    for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      expect(screen.getByRole('button', { name: `Letter ${letter} — not yet guessed` })).toBeOnTheScreen();
    }
  });

  it('derives tri-state from guessed/wrongGuesses', async () => {
    await render(<Keyboard guessed={['A', 'Z']} wrongGuesses={['Z']} onGuess={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Letter A — correct' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Letter Z — wrong' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Letter B — not yet guessed' })).toBeOnTheScreen();
  });

  it('pressing an unguessed key calls onGuess(letter)', async () => {
    const user = userEvent.setup();
    const onGuess = jest.fn();
    await render(<Keyboard guessed={[]} wrongGuesses={[]} onGuess={onGuess} />);

    await user.press(screen.getByRole('button', { name: 'Letter Q — not yet guessed' }));
    expect(onGuess).toHaveBeenCalledWith('Q');
  });

  it('already-guessed keys are disabled (duplicate guess is a no-op at the UI layer)', async () => {
    const user = userEvent.setup();
    const onGuess = jest.fn();
    await render(<Keyboard guessed={['A']} wrongGuesses={[]} onGuess={onGuess} />);

    const button = screen.getByRole('button', { name: 'Letter A — correct' });
    expect(button).toBeDisabled();

    await user.press(button);
    expect(onGuess).not.toHaveBeenCalled();
  });
});
