// Word count, character count and reading time for the editor's status bar.

export interface TextStats {
  words: number;
  characters: number;
  /** Whole minutes at about 200 words a minute; 0 for empty text, at least 1 otherwise. */
  readingMinutes: number;
}

const WORDS_PER_MINUTE = 200;

export function textStats(text: string): TextStats {
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/u).length : 0;
  const characters = [...text.replace(/\n/g, "")].length;
  const readingMinutes = words === 0 ? 0 : Math.max(1, Math.round(words / WORDS_PER_MINUTE));
  return { words, characters, readingMinutes };
}
