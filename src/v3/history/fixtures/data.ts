import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { ACT } from '@/v3/workspace/fixtures/data';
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

/** In-memory history: the log above, and every restore write succeeds. Nothing leaves the browser. */
export function fixtureHistoryClient(): HistoryClient {
  return {
    listChanges: async () => ({ success: true, available: true, currentRevision: 5, entries: HISTORY_ENTRIES }),
    saveField: async (input) => ({
      status: 'saved',
      itemId: input.itemId,
      field: input.field,
      value: input.value,
      history: { recorded: false, reason: 'unconfigured' },
    }),
  };
}
