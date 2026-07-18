'use client';

import { EMOJI_CHOICES } from '../../../src/config/emoji-choices';

interface EmojiPickerProps {
  value: string;
  onChange: (emoji: string) => void;
}

/** Curated emoji grid (`EMOJI_CHOICES`, `src/config/emoji-choices.ts`) — config, not content, per the "content is config" invariant. */
export function EmojiPicker({ value, onChange }: EmojiPickerProps) {
  return (
    <div className="wf-emoji-grid" role="listbox" aria-label="Choose an emoji">
      {EMOJI_CHOICES.map((emoji) => (
        <button
          key={emoji}
          type="button"
          role="option"
          aria-selected={emoji === value}
          className={emoji === value ? 'wf-emoji-button wf-emoji-button-selected' : 'wf-emoji-button'}
          onClick={() => onChange(emoji)}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
