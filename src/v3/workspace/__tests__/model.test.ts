import { embedCellUrl } from '@/lib/richText';
import type { PlanActivity } from '@/lib/v3/plan/types';
import {
  TEAM_VIEWS,
  collapsedLine,
  formatClock,
  formatDuration,
  formatFileSize,
  insertAfter,
  previousActivityId,
  lastActivityId,
  isRelevant,
  moveLocal,
  peopleNames,
  retime,
  rosterLink,
  teamNoteText,
  teamView,
} from '../model';

function act(overrides: Partial<PlanActivity> = {}): PlanActivity {
  return {
    id: 1,
    order: 0,
    title: 'Fast Songs',
    titleText: 'Fast Songs',
    durationMinutes: 15,
    plannedStartMinutes: 0,
    plannedEndMinutes: 0,
    songItemId: null,
    detail: '',
    people: [],
    teamNotes: [],
    fields: {},
    ...overrides,
  };
}

const lighting = teamView('lighting');

describe('team views', () => {
  it('offers All then the six team views, in the SPEC order', () => {
    expect(TEAM_VIEWS.map((v) => v.label)).toEqual(['All', 'Platform', 'Band', 'Screens', 'Broadcast', 'Lighting', 'Audio']);
  });

  it('reads each team note from its Rock column, whatever the key case, including legacy Screens alias', () => {
    expect(teamView('band').columnKey).toBe('MAININSTRUMENT');
    expect(teamView('screens').columnKey).toBe('LED WALL');
    expect(teamView('broadcast').columnKey).toBe('OVERLAYBROADCAST');
    const a = act({ teamNotes: [{ key: 'Lighting', label: 'Lighting', value: '<p>Haze <b>on</b></p>' }] });
    expect(teamNoteText(a, lighting)).toBe('Haze on');
    expect(teamNoteText(a, teamView('audio'))).toBe('');
    const legacyScreens = act({ teamNotes: [{ key: 'LEDLIVESCREENS', label: 'LED / Live Screens', value: '<p>Lyrics up</p>' }] });
    expect(teamNoteText(legacyScreens, teamView('screens'))).toBe('Lyrics up');
    expect(isRelevant(legacyScreens, teamView('screens'))).toBe(true);
    expect(collapsedLine(legacyScreens, teamView('screens'), [])).toEqual({
      kind: 'team',
      label: 'Screens',
      text: 'Lyrics up',
    });
  });

  it('treats URL-only rich-text cells as relevant and shows the URL in collapsed summaries', () => {
    const urlOnly = embedCellUrl('', 'https://example.com/deck');
    const a = act({
      detail: urlOnly,
      teamNotes: [{ key: 'LED WALL', label: 'LED / Live Screens', value: urlOnly }],
    });
    expect(teamNoteText(a, teamView('screens'))).toBe('https://example.com/deck');
    expect(isRelevant(a, teamView('screens'))).toBe(true);
    expect(collapsedLine(a, teamView('screens'), [])).toEqual({
      kind: 'team',
      label: 'Screens',
      text: 'https://example.com/deck',
    });
    expect(collapsedLine(a, teamView('all'), [])).toEqual({
      kind: 'detail',
      text: 'https://example.com/deck',
    });
  });

  it('marks an activity relevant only when it has something for that team', () => {
    const withNote = act({ teamNotes: [{ key: 'LIGHTING', label: 'Lighting', value: 'Preach look' }] });
    const blankNote = act({ teamNotes: [{ key: 'LIGHTING', label: 'Lighting', value: '<p> </p>' }] });
    expect(isRelevant(withNote, lighting)).toBe(true);
    expect(isRelevant(blankNote, lighting)).toBe(false);
    expect(isRelevant(blankNote, teamView('all'))).toBe(true);
    expect(isRelevant(act({ people: [{ key: 'PLATFORM', label: 'Anchor', names: ['Ana Lopez'] }] }), teamView('platform'))).toBe(true);
    expect(isRelevant(act(), teamView('platform'))).toBe(false);
  });
});

describe('collapsedLine', () => {
  const a = act({
    detail: '<p>Welcome and   invite</p>',
    teamNotes: [{ key: 'LIGHTING', label: 'Lighting', value: 'Front wash only' }],
  });

  it("shows the selected team's note in a team view", () => {
    expect(collapsedLine(a, lighting, ['Song'])).toEqual({ kind: 'team', label: 'Lighting', text: 'Front wash only' });
  });

  it('shows songs before the detail preview, and the detail as one line', () => {
    expect(collapsedLine(a, teamView('all'), ['Morning Mercies', 'Alive in Us'])).toEqual({
      kind: 'songs',
      text: 'Morning Mercies · Alive in Us',
    });
    expect(collapsedLine(a, teamView('all'), [])).toEqual({ kind: 'detail', text: 'Welcome and invite' });
  });

  it('drops the detail preview on a quiet activity in a team view', () => {
    expect(collapsedLine(a, teamView('audio'), [])).toBeNull();
    expect(collapsedLine(a, teamView('audio'), ['Steadfast'])).toEqual({ kind: 'songs', text: 'Steadfast' });
  });
});

describe('formatting', () => {
  it('formats campus clock times', () => {
    expect(formatClock(0)).toBe('12:00 AM');
    expect(formatClock(8 * 60)).toBe('8:00 AM');
    expect(formatClock(9 * 60 + 5)).toBe('9:05 AM');
    expect(formatClock(12 * 60)).toBe('12:00 PM');
    expect(formatClock(22 * 60 + 44)).toBe('10:44 PM');
    expect(formatClock(24 * 60 + 30)).toBe('12:30 AM');
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(1 + 4 / 60)).toBe('1:04');
    expect(formatDuration(0.5)).toBe('0:30');
    expect(formatDuration(197 / 60)).toBe('3:17');
    // Issue 355: clock times keep the seconds underneath and show the nearest minute.
    expect(formatClock(17 * 60 + 7 + 197 / 60)).toBe('5:10 PM');
    expect(formatClock(9 * 60 + 29.5)).toBe('9:30 AM');
    expect(formatClock(9 * 60 + 29 + 29 / 60)).toBe('9:29 AM');
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(-3)).toBe('0 min');
  });

  it('formats file sizes', () => {
    expect(formatFileSize(undefined)).toBe('');
    expect(formatFileSize(219_136)).toBe('214 KB');
    expect(formatFileSize(100)).toBe('1 KB');
    expect(formatFileSize(3 * 1024 * 1024)).toBe('3.0 MB');
  });

  it('lists each person once in column order', () => {
    const a = act({
      people: [
        { key: 'PLATFORM', label: 'Anchor', names: ['Ana Lopez', ' Hannah Lim '] },
        { key: 'MC', label: 'MC', names: ['Ana Lopez', ''] },
      ],
    });
    expect(peopleNames(a)).toEqual(['Ana Lopez', 'Hannah Lim']);
  });
});

describe('roster link', () => {
  it('is unavailable when any role could not be read, linked when any role is from Rock', () => {
    expect(rosterLink([{ state: 'linked' }, { state: 'unavailable' }])).toBe('unavailable');
    expect(rosterLink([{ state: 'not-linked' }, { state: 'linked' }])).toBe('linked');
    expect(rosterLink([{ state: 'not-linked' }])).toBe('not-linked');
  });
});

describe('local structural changes', () => {
  const rows = [act({ id: 1, durationMinutes: 10 }), act({ id: 2, durationMinutes: 5 }), act({ id: 3, durationMinutes: 20 })];

  it('moves an activity one place and leaves the ends alone', () => {
    expect(moveLocal(rows, 2, 'up').map((r) => r.id)).toEqual([2, 1, 3]);
    expect(moveLocal(rows, 2, 'down').map((r) => r.id)).toEqual([1, 3, 2]);
    expect(moveLocal(rows, 1, 'up').map((r) => r.id)).toEqual([1, 2, 3]);
    expect(moveLocal(rows, 3, 'down').map((r) => r.id)).toEqual([1, 2, 3]);
  });

  it('inserts after an activity, at the top for null, at the end for an unknown id', () => {
    const extra = act({ id: 9 });
    expect(insertAfter(rows, 1, extra).map((r) => r.id)).toEqual([1, 9, 2, 3]);
    expect(insertAfter(rows, null, extra).map((r) => r.id)).toEqual([9, 1, 2, 3]);
    expect(insertAfter(rows, 77, extra).map((r) => r.id)).toEqual([1, 2, 3, 9]);
    expect(previousActivityId(rows, 2)).toBe(1);
    expect(previousActivityId(rows, 1)).toBeNull();
    expect(previousActivityId(rows, 77)).toBeNull();
  });

  it('adds at the end after the last row, and after nothing on an empty runsheet', () => {
    expect(lastActivityId([{ id: 4 }, { id: 2 }, { id: 9 }])).toBe(9);
    expect(lastActivityId([])).toBeNull();
  });

  it('re-walks planned times from the service start', () => {
    const timed = retime(moveLocal(rows, 3, 'up'), 8 * 60);
    expect(timed.map((r) => [r.id, r.plannedStartMinutes, r.plannedEndMinutes])).toEqual([
      [1, 480, 490],
      [3, 490, 510],
      [2, 510, 515],
    ]);
  });
});
