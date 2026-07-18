/**
 * Curated emoji grid for the category emoji picker (`app/(cms)/categories`).
 * Config, not content: this is a fixed set of *choices* the editor UI offers
 * (like the ROLES tuple in `roles.ts`), never a game-content value itself —
 * the emoji an editor actually picks for a category flows into a
 * `changeset_items` patch exactly like every other field, per the
 * patches-not-tables invariant. Deliberately a flat, de-duplicated array
 * (not grouped by theme) — the picker renders it as one scrollable grid.
 * `test/emoji-choices.test.ts` pins the ~120 count and de-duplication.
 */
export const EMOJI_CHOICES: readonly string[] = [
  // Animals
  '🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯',
  '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧', '🐦', '🦉', '🦇',
  '🐺', '🐗', '🐴', '🦄', '🐝', '🐢', '🐍', '🦎', '🐙', '🦀',
  '🐠', '🐬', '🐳', '🦈', '🦓', '🦒', '🐘', '🦛', '🐫', '🦘',
  // Food & drink
  '🍎', '🍌', '🍇', '🍓', '🍒', '🍍', '🥝', '🍅', '🥑', '🌽',
  '🥕', '🍞', '🧀', '🍔', '🍕', '🌮', '🍣', '🍦', '🍩', '🍪',
  '🎂', '🍭', '☕', '🍵', '🥤', '🍺', '🍷', '🥐', '🥞', '🍗',
  // Sports & activities
  '⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🎱', '🏓', '🏸', '🥊',
  '⛳', '🏹', '🎣', '🛹', '🎿', '🏄', '🚴', '🏊', '🎯', '🎳',
  // Nature, travel & objects
  '🌞', '🌙', '⭐', '⚡', '🔥', '❄️', '🌈', '🌊', '🌵', '🌴',
  '🌲', '🌸', '🍁', '🌍', '🚗', '🚕', '🚌', '🚀', '✈️', '🚂',
  '⛵', '🚲', '🏰', '🎡', '🎨', '🎭', '🎬', '🎵', '🎸', '📚',
] as const;
