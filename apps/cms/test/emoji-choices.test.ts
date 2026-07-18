import { describe, expect, it } from 'vitest';
import { EMOJI_CHOICES } from '../src/config/emoji-choices';

describe('EMOJI_CHOICES', () => {
  it('is a curated, de-duplicated grid of around 120 choices', () => {
    expect(EMOJI_CHOICES.length).toBeGreaterThanOrEqual(100);
    expect(EMOJI_CHOICES.length).toBeLessThanOrEqual(140);
    expect(new Set(EMOJI_CHOICES).size).toBe(EMOJI_CHOICES.length);
  });

  it('contains only non-empty emoji strings', () => {
    for (const emoji of EMOJI_CHOICES) {
      expect(typeof emoji).toBe('string');
      expect(emoji.length).toBeGreaterThan(0);
    }
  });
});
