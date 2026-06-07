// In-browser spellchecker backed by nspell (Hunspell-compatible) + the
// dictionary-en .aff/.dic pair we copied into /public/dictionaries/. The
// browser's native spellcheck menu exposes suggestions only in its OWN
// context menu — and we suppress that menu to render our custom one — so
// we ship our own dictionary and surface suggestions ourselves.
//
// Cost: ~540 KB raw for en.dic; loaded once, lazily, on first right-click.
// The module-level promise cache means concurrent callers share the same
// fetch + parse work.

import nspellFactory from "nspell";

export interface Spellchecker {
  /** True when the word is in the dictionary (or its affixed forms). */
  correct: (word: string) => boolean;
  /** Up to ~10 ranked suggestions for a misspelled word. */
  suggest: (word: string) => string[];
}

// nspell's typings aren't shipped; describe just what we use here.
type NspellInstance = {
  correct: (word: string) => boolean;
  suggest: (word: string) => string[];
};
type NspellFactory = (dict: { aff: string; dic: string }) => NspellInstance;

let cached: Promise<Spellchecker> | null = null;

/**
 * Lazily build and return the singleton spellchecker. Repeated callers
 * share the same in-flight Promise so the .aff/.dic files are fetched
 * exactly once per page session.
 */
export function getSpellchecker(): Promise<Spellchecker> {
  if (cached) return cached;
  cached = (async () => {
    const [affRes, dicRes] = await Promise.all([
      fetch("/dictionaries/en.aff"),
      fetch("/dictionaries/en.dic"),
    ]);
    if (!affRes.ok || !dicRes.ok) {
      throw new Error("Failed to load spellcheck dictionary");
    }
    const [aff, dic] = await Promise.all([affRes.text(), dicRes.text()]);
    const factory = nspellFactory as unknown as NspellFactory;
    const inst = factory({ aff, dic });
    return {
      correct: (word) => inst.correct(word),
      suggest: (word) => inst.suggest(word),
    };
  })();
  // If loading fails, clear the cache so the next right-click retries
  // instead of permanently locking the menu out of suggestions.
  cached.catch(() => {
    cached = null;
  });
  return cached;
}

// Matches letters (any script), digits, apostrophe, and hyphen — close
// enough to natural-language word boundaries for suggestion lookup.
const WORD_CHAR = /[\p{L}\p{N}'-]/u;

/**
 * Find the word (if any) containing `pos` inside `text`. Returns `null`
 * if `pos` sits on whitespace or punctuation. Used by the right-click
 * menu to figure out which word to fetch suggestions for.
 */
export function findWordAt(
  text: string,
  pos: number,
): { word: string; start: number; end: number } | null {
  if (pos < 0 || pos > text.length) return null;
  let start = pos;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
  let end = pos;
  while (end < text.length && WORD_CHAR.test(text[end])) end++;
  if (start === end) return null;
  const word = text.slice(start, end);
  // Pure-numeric / empty tokens aren't worth checking.
  if (!/[\p{L}]/u.test(word)) return null;
  return { word, start, end };
}
