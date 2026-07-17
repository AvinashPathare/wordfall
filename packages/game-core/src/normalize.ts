export class InvalidWordError extends Error {}

export function normalizeWord(raw: string): string {
  const s = raw.trim().replace(/\s+/g, ' ').toUpperCase();
  if (s.length < 2 || s.length > 24 || !/^[A-Z][A-Z '\-]*$/.test(s)) {
    throw new InvalidWordError(`invalid word: ${raw}`);
  }
  return s;
}
