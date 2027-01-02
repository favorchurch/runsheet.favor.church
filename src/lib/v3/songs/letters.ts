/**
 * The letters of a list that is in order of title or name (issue 800). "#" holds what starts with a number or a
 * sign. Pure.
 */
const A_TO_Z = Array.from({ length: 26 }, (_, at) => String.fromCharCode(65 + at));
export const LETTERS: readonly string[] = ['#', ...A_TO_Z];

const collator = new Intl.Collator('en', { sensitivity: 'base' });

/** The letter a title or a name stands under, as the lists sort it: "Émile" under E, "Øystein" under O. */
export function letterOf(text: string): string {
  const first = text.trim().normalize('NFKD').charAt(0);
  if (/[a-z]/i.test(first)) return first.toUpperCase();
  if (!/\p{Script=Latin}/u.test(first)) return '#';
  return A_TO_Z.findLast((letter) => collator.compare(first, letter) >= 0) ?? '#';
}

/** Each letter that has an entry, and the place of its first one in the whole list, from 0. */
export type LetterPlaces = Array<[letter: string, at: number]>;

/** `null`: an entry under no letter. */
export function letterPlaces(names: ReadonlyArray<string | null>): LetterPlaces {
  const places = new Map<string, number>();
  names.forEach((name, at) => {
    if (name === null) return;
    const letter = letterOf(name);
    if (!places.has(letter)) places.set(letter, at);
  });
  return [...places];
}
