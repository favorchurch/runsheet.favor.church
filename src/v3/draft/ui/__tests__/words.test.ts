/**
 * @jest-environment jsdom
 */
import { barText, changes, chipState, compactTime, discardedText, foundCopy, leaveCopy, type DraftBarState } from '../words';

const NOW = new Date(2026, 11, 26, 14, 0);
const at = (day: number, hour: number, minute: number) => new Date(2026, 11, day, hour, minute).toISOString();
const said = (state: DraftBarState) => {
  const { lead, rest } = barText(state);
  return lead + (rest ?? '');
};

describe('draft words (issue 542)', () => {
  it('has one wording for one and for many', () => {
    expect([changes(1), changes(6), changes(128)]).toEqual(['1 change', '6 changes', '128 changes']);
  });

  it.each<[DraftBarState, string]>([
    [{ kind: 'changed', count: 6 }, '6 changes not saved'],
    [{ kind: 'changed', count: 1 }, '1 change not saved'],
    [{ kind: 'saving', count: 6 }, 'Saving 6 changes'],
    [{ kind: 'saved' }, 'Saved'],
    [{ kind: 'failed', count: 6 }, 'Could not save · 6 changes are still here'],
    [{ kind: 'failed', count: 1 }, 'Could not save · 1 change is still here'],
    [{ kind: 'failed', count: 6, unanswered: true }, 'No answer, so it may have been saved'],
    [{ kind: 'failed', count: 6, outdated: true }, 'Not saved, reload the page first'],
    [{ kind: 'failed', count: 6, outdated: true, unanswered: true }, 'It may have been saved, reload the page first'],
    [{ kind: 'partly', notSaved: 1, saved: 5 }, '1 not saved · 5 saved'],
    [{ kind: 'review', review: 1, count: 6 }, '1 to review · 6 changes not saved'],
    [{ kind: 'offline', count: 6 }, '6 changes · offline, kept on this device'],
    [{ kind: 'offline', count: 6, unkept: true }, '6 changes · offline, keep this page open'],
    [{ kind: 'offline', count: 1, unkept: true }, '1 change · offline, keep this page open'],
  ])('%o reads "%s"', (state, words) => {
    expect(said(state)).toBe(words);
  });

  it('gives the chip that goes with each bar state', () => {
    expect(chipState({ kind: 'changed', count: 6 })).toEqual({ kind: 'changed', count: 6 });
    expect(chipState({ kind: 'failed', count: 6 })).toEqual({ kind: 'changed', count: 6 });
    expect(chipState({ kind: 'partly', notSaved: 1, saved: 5 })).toEqual({ kind: 'partly', count: 1 });
    expect(chipState({ kind: 'review', review: 1, count: 6 })).toEqual({ kind: 'review', count: 1 });
    expect(chipState({ kind: 'saving', count: 6 })).toEqual({ kind: 'saving' });
    expect(chipState({ kind: 'saved' })).toBeUndefined();
    expect(chipState({ kind: 'offline', count: 6 })).toBeUndefined();
    expect(chipState(null)).toBeUndefined();
  });

  it('asks about the Table by count and about an activity by name', () => {
    expect(leaveCopy(6)).toEqual({ title: 'Save 6 changes?', body: 'They are not stored yet, and nobody else sees them.' });
    expect(leaveCopy(1)).toEqual({ title: 'Save 1 change?', body: 'It is not stored yet, and nobody else sees it.' });
    expect(leaveCopy(2, 'MC2')).toEqual({ title: 'Save changes to MC2?', body: '2 changes are not stored yet, and nobody else sees them.' });
    expect(leaveCopy(1, 'MC2').body).toBe('1 change is not stored yet, and nobody else sees it.');
  });

  it('never leaves a gap where a new activity has no title yet', () => {
    expect(leaveCopy(2, ' ').title).toBe('Save changes to this activity?');
    expect(foundCopy(2, at(26, 9, 41), '', NOW).what).toBe('2 changes to this activity from 9:41AM today were not saved.');
    expect(discardedText(2, '')).toBe('Changes to this activity discarded');
  });

  it('writes a time without the space', () => {
    expect(compactTime(Date.parse(at(26, 9, 41)))).toBe('9:41AM');
  });

  it('says when a kept draft is from, today or an earlier day', () => {
    expect(foundCopy(6, at(26, 9, 41), undefined, NOW).what).toBe('6 changes to this runsheet from 9:41AM today were not saved.');
    expect(foundCopy(2, at(26, 9, 41), 'MC2', NOW).what).toBe('2 changes to MC2 from 9:41AM today were not saved.');
    expect(foundCopy(1, at(24, 9, 41), undefined, NOW).what).toBe('1 change to this runsheet from 9:41AM on 24 Dec was not saved.');
    expect(foundCopy(6, 'not a time', undefined, NOW).what).toBe('6 changes to this runsheet were not saved.');
    expect(foundCopy(6, at(26, 9, 41), undefined, NOW).kept).toBe('They are kept on this device only. Nobody else sees them until you save.');
  });

  it('names what Cancel dropped', () => {
    expect(discardedText(6)).toBe('6 changes discarded');
    expect(discardedText(2, 'MC2')).toBe('Changes to MC2 discarded');
  });
});
