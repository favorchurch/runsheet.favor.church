import { titleKeys } from './titleKey';

describe('titleKeys', () => {
  it.each([
    ['Joy (E)', ['E'], 'E'],
    ['Joy (B♭ – B)', ['Bb', 'B'], 'Bb-B'],
    ['Joy (Bb-B→C - D♯)', ['Bb', 'B', 'C', 'D#'], 'Bb-B-C-D#'],
  ])('parses %s', (title, keys, text) => {
    expect(titleKeys(title as string)).toEqual({ name: 'Joy', keys, text });
  });
  it.each(['Joy (Reprise)', 'Joy (G/B)', 'Joy (Live)', 'Joy (A-Team)', 'Joy'])('ignores %s', (title) => {
    expect(titleKeys(title)).toBeNull();
  });
});
