import { titleKeys } from './titleKey';

describe('titleKeys', () => {
  it.each([
    ['Joy (E)', ['E'], 'E'],
    ['Joy (B♭ – B)', ['Bb', 'B'], 'Bb-B'],
    ['Joy (Bb-B→C - D♯)', ['Bb', 'B', 'C', 'D#'], 'Bb-B-C-D#'],
  ])('reads %s in brackets', (title, keys, text) => {
    expect(titleKeys(title)).toEqual({ name: 'Joy', keys, text, lead: '(', tail: ')' });
  });
  it.each([
    ['Joy - Key C#', ['C#'], '- Key '],
    ['Joy – key of c#', ['C#'], '– key of '],
    ['Joy - KEY BB', ['Bb'], '- KEY '],
    ['Joy- Key: F#m', ['F#m'], '- Key: '],
    ['Joy - Key Bb-B - C', ['Bb', 'B', 'C'], '- Key '],
  ])('reads %s after a dash', (title, keys, lead) => {
    expect(titleKeys(title)).toEqual({ name: 'Joy', keys, text: keys.join('-'), lead, tail: '' });
  });
  it('keeps an earlier dash or note in the name', () => {
    expect(titleKeys('Joy - Live - Key D')).toMatchObject({ name: 'Joy - Live', text: 'D' });
    expect(titleKeys('Joy (Reprise) - Key D')).toMatchObject({ name: 'Joy (Reprise)', text: 'D' });
  });
  it.each([
    'Joy (Reprise)', 'Joy (G/B)', 'Joy (Live)', 'Joy (A-Team)', 'Joy', 'Joy (e)',
    'Joy - D', 'Joy - Key', 'Joy - Key Change', 'Joy - Key Dance', 'Key D', 'Handover - Key person',
  ])('ignores %s', (title) => {
    expect(titleKeys(title)).toBeNull();
  });
});
