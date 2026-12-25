import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { ACT } from '@/v3/workspace/fixtures/data';
import { APPLY_POINT_FIELD_KEY } from '@/lib/v3/apply/types';
import type { HistoryClient } from '../types';

/** 8:00 AM on Sun 13 Dec in Manila: the clock the D10 and M40 renders read their times against. */
export const HISTORY_NOW = new Date('2026-12-13T00:00:00.000Z');
export const HISTORY_TIME_ZONE = 'Asia/Manila';

const CHANNEL = 2291;
let nextId = 1;

function entry(
  revision: number,
  changedAt: string,
  actorDisplayName: string,
  itemId: number | null,
  fieldKey: string,
  summary: string,
  beforeValue: string | null = null,
  afterValue: string | null = null,
): V3ChangeLogEntry {
  return {
    id: nextId++,
    channelId: CHANNEL,
    revision,
    entryIndex: 0,
    actorPersonId: 200 + revision,
    actorDisplayName,
    changedAt,
    itemId,
    fieldKey,
    beforeValue,
    afterValue,
    summary,
  };
}

/** The five versions in D10 and M40, newest first. All names are fictional. */
export const HISTORY_ENTRIES: V3ChangeLogEntry[] = [
  entry(5, '2026-12-12T23:48:00.000Z', 'Paolo Reyes', ACT.sermon, 'DURATION', 'Sermon: duration 42 to 45 min. Later activities moved 3 min later.', '42', '45'),
  entry(4, '2026-12-12T23:31:00.000Z', 'Mara Santos', ACT.mc2, 'DESCRIPTION', 'MC2: detail updated. Added "Next steps: Grow Class starts 10 January".', '<p>Pray out of worship</p>', '<p>Pray out of worship</p><p>Next steps: Grow Class starts 10 January</p>'),
  entry(3, '2026-12-12T13:14:00.000Z', 'Hannah Lim', ACT.slowSongs, 'MAININSTRUMENT', 'Slow Songs: replaced "Still Waters" with "Even Here". Key C.', 'Keys lead', 'Keys lead, acoustic guitar'),
  entry(2, '2026-12-12T08:02:00.000Z', 'Mara Santos', ACT.justAMinute, 'order', 'Moved Just A Minute before Sermon.'),
  entry(1, '2026-12-10T10:40:00.000Z', 'Mara Santos', null, 'activity', 'Created from template "Sunday Service".'),
];

/** Entries as the app stored them before readable summaries (runsheet#357): database keys and raw HTML. */
export const RAW_HISTORY_ENTRIES: V3ChangeLogEntry[] = [
  entry(9, '2026-12-12T23:48:00.000Z', 'Paolo Reyes', ACT.mc2, 'MCTALKINGPOINTS', 'Set MCTALKINGPOINTS on "MC2" to "<ol><li><p>We\'ll be doing something for our </p></li></ol><p></p>"', null, '<ol><li><p>We\'ll be doing something for our </p></li></ol><p></p>'),
  entry(8, '2026-12-12T23:47:00.000Z', 'Paolo Reyes', ACT.mc2, 'MCTALKINGPOINTS', 'Updated MCTALKINGPOINTS on "MC2"', '<p>a</p>', '<p>ab</p>'),
  entry(7, '2026-12-12T23:46:30.000Z', 'Paolo Reyes', ACT.mc2, 'MCTALKINGPOINTS', 'Updated MCTALKINGPOINTS on "MC2"', '<p></p>', '<p>a</p>'),
  entry(6, '2026-12-12T23:30:00.000Z', 'Mara Santos', ACT.sermon, 'ACTIVITYTITLE', 'Updated ACTIVITYTITLE on "Sermon"', '<p>Sermon</p>', '<p>The Sermon</p>'),
  ...HISTORY_ENTRIES.slice(2),
];

const DELETED = [
  { id: 9001, title: 'Offering' },
  { id: 9002, title: 'Ministry spotlight: the Hospitality team welcomes first-time guests and shares how to join the Sunday crew' },
];

/** An apply that deleted two activities, then the newest three versions above: what the result renders restore. */
const APPLIED_ENTRIES: V3ChangeLogEntry[] = [
  ...HISTORY_ENTRIES.slice(0, 3),
  ...DELETED.map(({ id, title }) => entry(2, '2026-12-11T09:00:00.000Z', 'Mara Santos', id, 'activity', `Deleted activity "${title}"`, title)),
  entry(1, '2026-12-11T09:00:00.000Z', 'Mara Santos', null, APPLY_POINT_FIELD_KEY, 'Before changes from the 9 AM service'),
];

/** The activities D10-long refuses fields on, renamed so that its list has to wrap. */
export const LONG_TITLES: Record<number, string> = {
  [ACT.fastSongs]: 'Fast Songs with the full band, two worship leaders, the youth choir and a countdown straight out of the pre-roll',
  [ACT.slowSongs]: 'Slow Songs leading into a time of prayer for families, students and everyone visiting for the first time today',
  [ACT.mc2]: 'MC2 with the giving moment, the new people welcome and every next step announcement for the coming month',
  [ACT.sermon]: 'Sermon: Rooted, part three, Deep Water, with two video clips and a response song chosen by the preacher',
};

/** Seven fields changed since the first version, all on activities in LONG_TITLES. */
const LONG_ENTRIES: V3ChangeLogEntry[] = [
  ...(
    [
      [ACT.fastSongs, 'LIGHTING'],
      [ACT.fastSongs, 'AUDIO'],
      [ACT.slowSongs, 'MAININSTRUMENT'],
      [ACT.slowSongs, 'LED WALL'],
      [ACT.mc2, 'DESCRIPTION'],
      [ACT.mc2, 'OVERLAYBROADCAST'],
      [ACT.sermon, 'DURATION'],
    ] as const
  ).map(([itemId, field]) => entry(2, '2026-12-12T23:48:00.000Z', 'Paolo Reyes', itemId, field, 'Updated for the 9 AM service', '30', '45')),
  HISTORY_ENTRIES[HISTORY_ENTRIES.length - 1],
];

export type RestoreOutcome = 'partly' | 'stopped' | 'restored' | 'fields' | 'long';

/**
 * The history behind the restore result renders. Restored: every write is saved and two deleted
 * activities come back. Fields: every write is saved and nothing was deleted. Long: every write is
 * refused. Partly and stopped answer each write in turn: one saved, one changed by someone else and
 * one refused, or one saved and then no answer.
 */
export function resultHistoryClient(result: RestoreOutcome): HistoryClient {
  if (result === 'fields') return fixtureHistoryClient();
  if (result === 'long') {
    return { ...fixtureHistoryClient(LONG_ENTRIES), saveField: async () => ({ status: 'failed', reason: 'rejected', error: 'Refused.' }) };
  }
  const saving = fixtureHistoryClient(APPLIED_ENTRIES);
  const bringingBack: HistoryClient = {
    ...saving,
    previewAppliedDeletes: async () => ({ success: true, comingBack: DELETED.map((d) => d.id), back: {} }),
    restoreAppliedDeletes: async () => ({ success: true, restored: DELETED.length, came: DELETED.map((d) => d.title), failed: [] }),
  };
  if (result === 'restored') return bringingBack;
  let writes = 0;
  return {
    ...bringingBack,
    saveField: async (input) => {
      const write = writes++;
      if (write === 0) return saving.saveField(input);
      if (result === 'stopped') throw new Error('No answer.');
      return write === 1
        ? { status: 'conflict', itemId: input.itemId, field: input.field, theirs: '', by: null }
        : { status: 'failed', reason: 'rejected', error: 'Refused.' };
    },
  };
}

/** In-memory history: the log above, and every restore write succeeds. Nothing leaves the browser. */
export function fixtureHistoryClient(entries: V3ChangeLogEntry[] = HISTORY_ENTRIES): HistoryClient {
  return {
    listChanges: async () => ({ success: true, available: true, currentRevision: 9, entries }),
    saveField: async (input) => ({
      status: 'saved',
      itemId: input.itemId,
      field: input.field,
      value: input.value,
      history: { recorded: false, reason: 'unconfigured' },
    }),
  };
}
