import { LETTERS, letterOf, letterPlaces } from './letters';

it('has # and the 26 letters', () => {
  expect(LETTERS.join('')).toBe('#ABCDEFGHIJKLMNOPQRSTUVWXYZ');
});

it.each([
  ['amber', 'A'],
  [' Zion', 'Z'],
  ['Émile', 'E'],
  ['Øystein', 'O'],
  ['Łukasz', 'L'],
  ['Æther', 'A'],
  ['247 365', '#'],
  ['(Live) Amber', '#'],
  ['“Amber”', '#'],
  ['愛', '#'],
  ['', '#'],
])('puts %p under %s', (text, letter) => {
  expect(letterOf(text)).toBe(letter);
});

it('gives the first place of each letter that has an entry, and none to an entry with no name', () => {
  expect(letterPlaces(['7 Lanterns', 'Amber', 'Arbor', 'Émile', 'Zion', null])).toEqual([['#', 0], ['A', 1], ['E', 3], ['Z', 4]]);
  expect(letterPlaces([null])).toEqual([]);
});
