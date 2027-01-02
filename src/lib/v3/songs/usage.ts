/**
 * Where songs were sung (issue 669): runsheet rows that link a song, as services one person may see.
 * Pure; the server actions read Rock, this decides what counts.
 */
import { htmlToPlainText } from '@/lib/richText';
import { canViewRunsheetChannel, runsheetHomeCampus, type ChannelAccessSession } from '@/lib/runsheetChannelAccess';
import { isGlobalRunsheetTitle } from '@/lib/runsheetCampus';
import { parseTimeToSortSignature } from '@/lib/runsheetDate';
import type { GrowSchedule } from '@/lib/growRunsheets';
import { hasActiveFillToken } from '@/lib/v3/global/fillToken';
import { buildServiceRow } from '@/lib/v3/services/serviceList';
import { isTemplateChannelName } from '@/lib/v3/templates/model';
import { titleKeys } from './titleKey';
import type { SongHistory, SongService, SongUsageSummary } from './types';

export interface UsageSources {
  /** Every runsheet channel. */
  channels: ReadonlyArray<{ Id: number; Name?: string | null; Guid?: string | null; ForeignId?: number | string | null }>;
  /** Every runsheet row. Rows of other channels are ignored. */
  rows: ReadonlyArray<{ Id: number; ContentChannelId: number; Order?: number | null; Title?: string | null }>;
  /** The values of the rows' song field and title field. */
  values: ReadonlyArray<{ AttributeId: number; EntityId: number; Value?: string | null }>;
  songFieldId: number;
  titleFieldId?: number;
  songKeysFieldId?: number;
}

export interface UsageViewer {
  session: ChannelAccessSession;
  growSchedules: GrowSchedule[];
  now: Date;
}

/** One service a song is in. */
export type SongUse = SongService & { past: boolean };

/** The keys played in one row, in the order they are played. None: no key on record. */
function rowKeys(title: string, stored?: string): string[] {
  const keys = (stored ?? '').split('-').map((key) => key.trim()).filter(Boolean);
  if (keys.length) return keys;
  return titleKeys(htmlToPlainText(title))?.keys ?? [];
}

/**
 * The services each song is in, by song id, as this person may see them. The one place that decides
 * what counts: no templates, no undated runsheets, nothing the person may not open. A song that is
 * in a service twice counts once, with its keys in row order.
 */
export function usesFor(sources: UsageSources, viewer: UsageViewer, onlySongId?: number): Map<number, SongUse[]> {
  const songOfRow = new Map<number, number>();
  const titleOfRow = new Map<number, string>();
  const keysOfRow = new Map<number, string>();
  for (const value of sources.values) {
    if (value.AttributeId === sources.songFieldId) {
      const songId = Number.parseInt(value.Value ?? '', 10);
      if (songId > 0 && (onlySongId === undefined || songId === onlySongId)) songOfRow.set(value.EntityId, songId);
    } else if (value.AttributeId === sources.titleFieldId && value.Value) {
      titleOfRow.set(value.EntityId, value.Value);
    } else if (value.AttributeId === sources.songKeysFieldId && value.Value) {
      keysOfRow.set(value.EntityId, value.Value);
    }
  }

  /** Channel id, then song id, to the keys of its rows. */
  const linked = new Map<number, Map<number, string[]>>();
  const inOrder = sources.rows
    .filter((row) => songOfRow.has(row.Id))
    .sort((a, b) => (a.Order ?? 0) - (b.Order ?? 0) || a.Id - b.Id);
  for (const row of inOrder) {
    const songs = linked.get(row.ContentChannelId) ?? new Map<number, string[]>();
    linked.set(row.ContentChannelId, songs);
    const songId = songOfRow.get(row.Id)!;
    const keys = songs.get(songId) ?? [];
    songs.set(songId, keys);
    for (const key of rowKeys(titleOfRow.get(row.Id) || row.Title || '', keysOfRow.get(row.Id))) {
      if (keys[keys.length - 1] !== key) keys.push(key);
    }
  }

  const { session, growSchedules, now } = viewer;
  const clockCampus = runsheetHomeCampus(session) ?? 'MNL';
  const uses = new Map<number, SongUse[]>();
  for (const channel of sources.channels) {
    const songs = linked.get(channel.Id);
    const title = channel.Name?.trim();
    if (!songs || !title || isTemplateChannelName(title)) continue;
    if (isGlobalRunsheetTitle(title) && hasActiveFillToken(channel)) continue;
    if (!canViewRunsheetChannel(session, title, growSchedules, { channelGuid: channel.Guid })) continue;
    const row = buildServiceRow({ id: channel.Id, title, canEdit: false, session, growSchedules, now, clockCampus });
    if (!row.date) continue;
    for (const [songId, keys] of songs) {
      const list = uses.get(songId) ?? [];
      uses.set(songId, list);
      list.push({
        serviceId: row.id,
        date: row.date,
        campus: row.campus,
        time: row.time,
        name: row.name,
        ...(keys.length ? { key: keys.join('-') } : {}),
        past: row.group === 'archived' || row.group === 'today',
      });
    }
  }
  return uses;
}

/**
 * Only what `usesFor` can count: the rows that link a song, their values and their runsheets. It gives the same
 * uses as the whole of `sources`, and is a good deal smaller to keep.
 */
export function linkedSources(sources: UsageSources): UsageSources {
  const linked = new Set(
    sources.values
      .filter((value) => value.AttributeId === sources.songFieldId && Number.parseInt(value.Value ?? '', 10) > 0)
      .map((value) => value.EntityId),
  );
  const rows = sources.rows.filter((row) => linked.has(row.Id));
  const withRows = new Set(rows.map((row) => row.ContentChannelId));
  return {
    ...sources,
    rows,
    values: sources.values.filter((value) => linked.has(value.EntityId)),
    channels: sources.channels.filter((channel) => withRows.has(channel.Id)),
  };
}

const when = (use: SongUse) => `${use.date}_${parseTimeToSortSignature(use.time) || '00:00:00'}`;
const soonestFirst = (a: SongUse, b: SongUse) => when(a).localeCompare(when(b)) || a.serviceId - b.serviceId;

function split(uses: readonly SongUse[]) {
  const sorted = [...uses].sort(soonestFirst);
  return { coming: sorted.filter((use) => !use.past), past: sorted.filter((use) => use.past).reverse() };
}

export function summarise(uses: ReadonlyMap<number, SongUse[]>): Record<number, SongUsageSummary> {
  return Object.fromEntries(
    [...uses].map(([songId, list]) => {
      const { coming, past } = split(list);
      const last = past[0] ? { date: past[0].date, campus: past[0].campus } : undefined;
      return [songId, { sung: past.length, coming: coming.length, ...(last ? { last } : {}) }];
    }),
  );
}

const plainKey = (key: string) => key.trim().replace(/♯/g, '#').replace(/♭/g, 'b').toLowerCase();

/** One song's services. `originalKey` is the library's key of the song, as typed. */
export function historyOf(uses: readonly SongUse[], originalKey: string | undefined): SongHistory {
  const { coming, past } = split(uses);
  const counts = new Map<string, number>();
  for (const use of past) if (use.key) counts.set(use.key, (counts.get(use.key) ?? 0) + 1);
  const service = ({ past: _past, ...rest }: SongUse): SongService => rest;
  return {
    ...(past[0] ? { last: service(past[0]) } : {}),
    keys: [...counts]
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => ({ key, count, original: originalKey !== undefined && plainKey(key) === plainKey(originalKey) })),
    unrecorded: past.filter((use) => !use.key).length,
    coming: coming.map(service),
    past: past.map(service),
  };
}
