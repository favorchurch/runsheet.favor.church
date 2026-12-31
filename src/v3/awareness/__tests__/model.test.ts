import type { V3ChangeLogEntry, V3PresenceEntry } from '@/lib/v3/store/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import {
  POLL_HIDDEN_MS,
  POLL_MAX_MS,
  POLL_VISIBLE_MS,
  changesOnly,
  editingByItem,
  initials,
  landedMessage,
  mergeEntries,
  otherPeople,
  pollDelay,
  relativeTime,
  remoteEntries,
  toWorkspaceChanges,
} from '../model';

const NOW = Date.parse('2026-12-13T01:46:00.000Z');
const activities = fixturePlan({ canEdit: true }).activities;

let id = 0;
function entry(over: Partial<V3ChangeLogEntry>): V3ChangeLogEntry {
  id += 1;
  return {
    id,
    channelId: 2291,
    revision: 1,
    entryIndex: 0,
    actorPersonId: 2,
    actorDisplayName: 'Paolo Reyes',
    changedAt: new Date(NOW - 12 * 60_000).toISOString(),
    itemId: ACT.mc2,
    fieldKey: 'DESCRIPTION',
    beforeValue: null,
    afterValue: null,
    summary: 'Detail updated',
    ...over,
  };
}

function person(personId: number, displayName: string, editingItemId: number | null = null): V3PresenceEntry {
  return {
    channelId: 2291,
    personId,
    displayName,
    mode: editingItemId === null ? 'viewing' : 'editing',
    editingItemId,
    lastHeartbeatAt: '',
    expiresAt: '',
  };
}

describe('poll cadence', () => {
  it('polls every 5 s while visible and once a minute while hidden', () => {
    expect(POLL_VISIBLE_MS).toBe(5_000);
    expect(pollDelay(true, 0)).toBe(5_000);
    expect(pollDelay(false, 0)).toBe(POLL_HIDDEN_MS);
    expect(POLL_HIDDEN_MS).toBeGreaterThan(POLL_VISIBLE_MS);
  });

  it('doubles after failures up to a minute', () => {
    expect(pollDelay(true, 1)).toBe(10_000);
    expect(pollDelay(true, 2)).toBe(20_000);
    expect(pollDelay(true, 10)).toBe(POLL_MAX_MS);
    expect(pollDelay(false, 3)).toBe(POLL_HIDDEN_MS);
  });
});

describe('a reset in the log', () => {
  const point = (revision: number) => entry({ revision, itemId: null, fieldKey: 'reset-point', summary: 'Reset to template "Sunday Service".' });
  const mark = (revision: number, how: string, of: number) => entry({ revision, itemId: null, fieldKey: 'reset-mark', beforeValue: how, afterValue: String(of) });

  it('is a change, its marks are not, and one given up before it wrote anything is none', () => {
    const edit = entry({ revision: 2 });
    const log = [mark(8, 'done', 6), mark(7, 'begun', 6), point(6), mark(5, 'void', 4), point(4), edit];
    expect(changesOnly(log).map(({ revision }) => revision)).toEqual([6, 2]);
    expect(remoteEntries(log, 1).map(({ revision }) => revision)).toEqual([6, 2]);
  });

  it('given up takes along what was logged beside it', () => {
    const link = { ...point(4), entryIndex: 1, fieldKey: 'apply-delete', itemId: 9 };
    expect(changesOnly([mark(5, 'void', 4), link, point(4)])).toEqual([]);
  });
});

describe('labels', () => {
  it('writes relative times', () => {
    expect(relativeTime(new Date(NOW - 10_000).toISOString(), NOW)).toBe('just now');
    expect(relativeTime(new Date(NOW - 12 * 60_000).toISOString(), NOW)).toBe('12 min ago');
    expect(relativeTime(new Date(NOW - 3 * 3_600_000).toISOString(), NOW)).toBe('3 h ago');
    expect(relativeTime(new Date(NOW - 50 * 3_600_000).toISOString(), NOW)).toBe('2 d ago');
    expect(relativeTime('not a date', NOW)).toBe('');
  });

  it('makes initials from names', () => {
    expect(initials('Paolo Reyes')).toBe('PR');
    expect(initials('Tess Navarro-Villaseñor')).toBe('TN');
    expect(initials('Ptr. Noel Aquino')).toBe('PA');
    expect(initials('hannah')).toBe('HA');
    expect(initials('  ')).toBe('?');
    expect(initials('Test Person (with Helper)')).toBe('TP');
    expect(initials('Test (with Helper)')).toBe('TE');
    expect(initials('Test Person (with Helper) Sample')).toBe('TS');
  });
});

describe('remote changes', () => {
  it('keeps only changes by someone else, and none while self is unknown', () => {
    const mine = entry({ actorPersonId: 1 });
    const theirs = entry({ actorPersonId: 2 });
    expect(remoteEntries([mine, theirs], 1)).toEqual([theirs]);
    expect(remoteEntries([mine, theirs], null)).toEqual([]);
  });

  it('merges without duplicates, newest first', () => {
    const a = entry({ revision: 1 });
    const b = entry({ revision: 3 });
    const c = entry({ revision: 2 });
    expect(mergeEntries([a, b], [b, c]).map((e) => e.revision)).toEqual([3, 2, 1]);
  });

  it('shows one change per activity (its newest), with who and when, and a bar count', () => {
    const onMarkSeen = jest.fn();
    const changes = toWorkspaceChanges(
      [
        entry({ revision: 1, summary: 'Older detail', changedAt: new Date(NOW - 40 * 60_000).toISOString() }),
        entry({ revision: 3, summary: 'Detail updated' }),
        entry({ revision: 2, itemId: ACT.sermon, summary: 'Duration 42 min to 45 min', actorDisplayName: 'Hannah Lim' }),
        entry({ revision: 4, itemId: 99_999, summary: 'Deleted activity "Old"' }),
        entry({ revision: 5, itemId: null, fieldKey: 'activity', summary: 'Service time changed' }),
      ],
      activities,
      NOW,
      onMarkSeen,
    );
    expect(changes?.items).toEqual([
      { title: 'Runsheet', text: 'Service time changed', when: '12 min ago', by: 'Paolo Reyes' },
      { title: 'Runsheet', text: 'Deleted activity "Old"', when: '12 min ago', by: 'Paolo Reyes' },
      { itemId: ACT.mc2, title: 'MC2', text: 'Detail updated', when: '12 min ago', by: 'Paolo Reyes' },
      { itemId: ACT.sermon, title: 'Sermon', text: 'Duration 42 min to 45 min', when: '12 min ago', by: 'Hannah Lim' },
    ]);
    expect(changes?.latest).toBe('12 min ago');
    expect(changes?.onMarkSeen).toBe(onMarkSeen);
    expect(toWorkspaceChanges([], activities, NOW)).toBeUndefined();
  });
});

describe('an apply-point', () => {
  const point = entry({ itemId: null, fieldKey: 'apply-point', summary: 'Before changes from 9AM' });

  it('is not a change to show, toast or mark an activity by', () => {
    expect(remoteEntries([point], 1)).toEqual([]);
    expect(landedMessage(remoteEntries([point], 1), activities)).toBeNull();
    expect(toWorkspaceChanges(remoteEntries([point], 1), activities, NOW)).toBeUndefined();
  });

  it('nor is the origin it records for a restored copy, for the toast or the last editor of a cell', () => {
    const origin = { ...point, id: point.id + 1000, entryIndex: 1, itemId: 9001, fieldKey: 'apply-delete', beforeValue: '103', afterValue: null };
    expect(remoteEntries([origin, point], 1)).toEqual([]);
    expect(landedMessage(remoteEntries([origin, point], 1), activities)).toBeNull();
    expect(toWorkspaceChanges(remoteEntries([origin, point], 1), activities, NOW)).toBeUndefined();
  });

  it('lists a delete once, without the link the apply logged with it', () => {
    const removal = entry({ revision: 2, itemId: 9001, fieldKey: 'activity', beforeValue: 'Offering', summary: 'Deleted activity "Offering"' });
    const link = { ...removal, id: removal.id + 1000, entryIndex: 1, fieldKey: 'apply-delete', beforeValue: null, afterValue: '1' };
    expect(remoteEntries([link, removal], 1)).toEqual([removal]);
    expect(toWorkspaceChanges(remoteEntries([link, removal], 1), activities, NOW)?.items).toHaveLength(1);
  });

  it('leaves the changes applied after it counted', () => {
    const applied = entry({ revision: 2 });
    expect(remoteEntries([point, applied], 1)).toEqual([applied]);
  });
});

describe('landed changes', () => {
  it('names who changed what', () => {
    expect(landedMessage([entry({})], activities)).toBe('Paolo Reyes changed MC2.');
    expect(landedMessage([entry({ revision: 2 }), entry({ itemId: ACT.sermon })], activities)).toBe('Paolo Reyes changed MC2 and Sermon.');
    expect(
      landedMessage(
        [entry({ revision: 3 }), entry({ revision: 2, itemId: ACT.sermon }), entry({ revision: 1, itemId: ACT.wrapUp, actorDisplayName: 'Hannah Lim' })],
        activities,
      ),
    ).toBe('Paolo Reyes and Hannah Lim changed MC2 and 2 more.');
    expect(landedMessage([entry({ itemId: null })], activities)).toBe('Paolo Reyes changed the runsheet.');
    expect(landedMessage([], activities)).toBeNull();
  });

  it('says "moved" when the change is to the order, and "changed" as soon as anything else is in with it', () => {
    expect(landedMessage([entry({ fieldKey: 'ORDER', actorDisplayName: 'Hannah Lim', itemId: ACT.justAMinute })], activities)).toBe('Hannah Lim moved Just A Minute.');
    expect(landedMessage([entry({ fieldKey: 'ORDER', revision: 2 }), entry({ fieldKey: 'DESCRIPTION' })], activities)).toBe('Paolo Reyes changed MC2.');
  });
});

describe('presence', () => {
  const people = [person(1, 'Mara Santos', ACT.mc2), person(2, 'Paolo Reyes'), person(3, 'Hannah Lim', ACT.slowSongs), person(4, 'Liza Ramos', ACT.slowSongs)];

  it('lists everyone else once', () => {
    expect(otherPeople([...people, person(2, 'Paolo Reyes', ACT.sermon)], 1).map((p) => [p.personId, p.mode])).toEqual([
      [2, 'editing'],
      [3, 'editing'],
      [4, 'editing'],
    ]);
  });

  it('maps the activities others are editing, never your own', () => {
    expect(editingByItem(people, 1)).toEqual({ [ACT.slowSongs]: 'Hannah Lim and Liza Ramos' });
  });
});
