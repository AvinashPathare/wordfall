import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { LivesHearts } from '../src/components/LivesHearts';
import styles from '../src/components/LivesHearts.module.css';

describe('LivesHearts', () => {
  it('renders maxWrong hearts, with livesLeft of them filled', () => {
    const { container } = render(<LivesHearts maxWrong={6} livesLeft={4} />);

    expect(container.querySelectorAll(`.${styles.filled}`)).toHaveLength(4);
    expect(container.querySelectorAll(`.${styles.empty}`)).toHaveLength(2);
  });

  it('exposes an accessible "<livesLeft> of <maxWrong> lives remaining" summary label', () => {
    render(<LivesHearts maxWrong={6} livesLeft={4} />);

    expect(screen.getByRole('img', { name: '4 of 6 lives remaining' })).toBeInTheDocument();
  });

  it('all hearts filled at full lives', () => {
    const { container } = render(<LivesHearts maxWrong={3} livesLeft={3} />);

    expect(container.querySelectorAll(`.${styles.filled}`)).toHaveLength(3);
    expect(container.querySelectorAll(`.${styles.empty}`)).toHaveLength(0);
  });

  it('no hearts filled at zero lives', () => {
    const { container } = render(<LivesHearts maxWrong={3} livesLeft={0} />);

    expect(container.querySelectorAll(`.${styles.filled}`)).toHaveLength(0);
    expect(container.querySelectorAll(`.${styles.empty}`)).toHaveLength(3);
  });

  it('is axe-clean', async () => {
    const { container } = render(<LivesHearts maxWrong={6} livesLeft={4} />);

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});
