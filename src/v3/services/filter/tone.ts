/**
 * Issue 625: the muted colour of a filter word, the same on its button and on the rows it finds. It comes from
 * the word alone, so a word keeps its colour on every visit and campus, and a new word needs no setting.
 */
export const TONES = 8;

/** Chosen so that the words in use when this was made (Metrotent, Crowne, Podium, Prayer, Presence...) differ. */
const SEED = 373;

/** 1 to TONES: the number in the class name v3-tone-N (pill.css). */
export function toneOf(key: string): number {
  let hash = SEED;
  for (let i = 0; i < key.length; i += 1) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619) >>> 0;
  return (((hash ^ (hash >>> 16)) >>> 0) % TONES) + 1;
}
