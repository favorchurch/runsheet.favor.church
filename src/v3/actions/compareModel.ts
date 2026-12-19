import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import { formatClock, formatDuration, matchesTeamView, peopleNames, teamView, type TeamViewId } from '@/v3/workspace/model';
import { DETAIL_KEYS, matchTitle, plainText } from './fieldModel';

/** How a service is named in compare: "Sunday Service", "11:00 AM", "today" or "Sun 13 Dec". */
export interface CompareService {
  channelId: number;
  title: string;
  time: string;
  day: string;
}

export type CompareSlot =
  | { service: CompareService; status: 'loading' }
  | { service: CompareService; status: 'failed' }
  | { service: CompareService; status: 'ready'; plan: ServicePlan };

export interface CompareField {
  key: string;
  label: string;
}

export type CompareCell =
  | { service: CompareService; status: 'loading' }
  | { service: CompareService; status: 'failed' }
  | { service: CompareService; status: 'missing' }
  | {
      service: CompareService;
      status: 'ok';
      start: string;
      /** Shown text per field key ('' when empty). */
      values: Record<string, string>;
      /** True where the value differs from the reference service (the first that has the activity). */
      differs: Record<string, boolean>;
    };

export interface CompareRow {
  key: string;
  title: string;
  /** "Differs", "Only in 11:00 AM today", "Not in 4:00 PM today", or '' when the activity matches. */
  tag: string;
  differs: boolean;
  /** Fields in display order: the core ones, then team notes. */
  fields: CompareField[];
  /** Keys of the team-note fields (not duration, people, song or detail). */
  extraKeys: string[];
  cells: CompareCell[];
}

export interface Comparison {
  rows: CompareRow[];
  /** Services that loaded; the first is the one values are marked against. */
  ready: CompareService[];
  differCount: number;
}

export const CORE_FIELDS: readonly CompareField[] = [
  { key: 'duration', label: 'Duration' },
  { key: 'people', label: 'People' },
  { key: 'song', label: 'Songs' },
  { key: 'detail', label: 'Detail' },
];

/** "11:00 AM today": a service named in a tag or a strip. */
export function shortName(service: CompareService): string {
  return [service.time, service.day].filter(Boolean).join(' ');
}

/** Activities are keyed by title; a repeated title is told apart by how many came before it. */
function keyed(activities: readonly PlanActivity[]): Array<{ key: string; activity: PlanActivity }> {
  const seen = new Map<string, number>();
  return activities.map((activity) => {
    const title = matchTitle(activity);
    const n = seen.get(title) ?? 0;
    seen.set(title, n + 1);
    return { key: `${title}::${n}`, activity };
  });
}

/**
 * The order activities are shown in: the first service's order, and an activity the first service
 * lacks sits after the activity it follows in its own service (design E6).
 */
export function alignOrder(lists: ReadonlyArray<ReadonlyArray<{ key: string }>>): string[] {
  const order: string[] = [];
  for (const list of lists) {
    let previous = -1;
    for (const { key } of list) {
      let index = order.indexOf(key);
      if (index < 0) {
        order.splice(previous + 1, 0, key);
        index = previous + 1;
      }
      previous = index;
    }
  }
  return order;
}

function isDetailKey(key: string): boolean {
  return DETAIL_KEYS.includes(key.toUpperCase());
}

/** Team notes with something in them, keyed by upper-case Rock key. */
function teamNotes(activity: PlanActivity): Map<string, string> {
  const notes = new Map<string, string>();
  for (const note of activity.teamNotes) {
    if (isDetailKey(note.key)) continue;
    const text = plainText(note.value);
    if (text) notes.set(note.key.toUpperCase(), text);
  }
  return notes;
}

/**
 * Lines up 1 to 4 services by activity name and marks every value that differs from the first
 * service that has the activity (design E6, E7, E9, E14). Start times are shown and never compared.
 * A team view compares the duration and that team's note (Platform: the people) only.
 */
export function buildComparison(
  slots: readonly CompareSlot[],
  viewId: TeamViewId,
  songTitle: (songId: number) => string,
): Comparison {
  const view = teamView(viewId);
  const ready = slots.filter((slot): slot is Extract<CompareSlot, { status: 'ready' }> => slot.status === 'ready');
  const lists = new Map(ready.map((slot) => [slot.service.channelId, keyed(slot.plan.activities)]));
  const order = alignOrder(ready.map((slot) => lists.get(slot.service.channelId)!));
  const labels = new Map<string, string>();
  for (const slot of ready) for (const col of slot.plan.columns) labels.set(col.key.toUpperCase(), col.name);

  const rows = order.map((key): CompareRow => {
    const found = slots.map((slot) => {
      if (slot.status !== 'ready') return { slot, activity: undefined };
      return { slot, activity: lists.get(slot.service.channelId)!.find((entry) => entry.key === key)?.activity };
    });
    const present = found.filter((entry) => entry.activity);
    const notes = new Map(present.map((entry) => [entry.slot.service.channelId, teamNotes(entry.activity!)]));

    let fields: CompareField[];
    if (view.id === 'all') {
      const extra = [...new Set(present.flatMap((entry) => [...notes.get(entry.slot.service.channelId)!.keys()]))];
      fields = [...CORE_FIELDS, ...extra.map((k) => ({ key: `note:${k}`, label: labels.get(k) ?? k }))];
    } else if (view.id === 'platform') {
      fields = [CORE_FIELDS[0], CORE_FIELDS[1]];
    } else {
      fields = [CORE_FIELDS[0], { key: 'team', label: view.label }];
    }

    const valueOf = (channelId: number, activity: PlanActivity, field: string): string => {
      if (field === 'duration') return formatDuration(activity.durationMinutes);
      if (field === 'people') return peopleNames(activity).join(', ');
      if (field === 'song') return activity.songItemId === null ? '' : songTitle(activity.songItemId);
      if (field === 'detail') return plainText(activity.detail);
      if (field === 'team') {
        const note = activity.teamNotes.find((n) => matchesTeamView(n.key, view));
        return note ? plainText(note.value) : '';
      }
      return notes.get(channelId)?.get(field.slice('note:'.length)) ?? '';
    };

    const reference = present[0];
    const refValues: Record<string, string> = {};
    if (reference) {
      for (const field of fields) refValues[field.key] = valueOf(reference.slot.service.channelId, reference.activity!, field.key);
    }
    let differCount = 0;
    const cells = found.map(({ slot, activity }): CompareCell => {
      if (slot.status !== 'ready') return { service: slot.service, status: slot.status };
      if (!activity) return { service: slot.service, status: 'missing' };
      const values: Record<string, string> = {};
      const differs: Record<string, boolean> = {};
      for (const field of fields) {
        values[field.key] = valueOf(slot.service.channelId, activity, field.key);
        differs[field.key] = activity !== reference.activity && values[field.key] !== refValues[field.key];
        if (differs[field.key]) differCount += 1;
      }
      return { service: slot.service, status: 'ok', start: formatClock(activity.plannedStartMinutes), values, differs };
    });

    const loaded = cells.filter((cell) => cell.status === 'ok' || cell.status === 'missing');
    const missing = loaded.filter((cell) => cell.status === 'missing');
    let tag = '';
    if (missing.length > 0 && present.length === 1 && loaded.length > 1) tag = `Only in ${shortName(present[0].slot.service)}`;
    else if (missing.length > 0) tag = `Not in ${missing.map((cell) => shortName(cell.service)).join(', ')}`;
    else if (differCount > 0) tag = 'Differs';

    const activity = reference?.activity;
    const title = (activity && (activity.titleText || plainText(activity.title))) || 'Untitled activity';
    const extraKeys = fields.filter((field) => field.key.startsWith('note:') || field.key === 'team').map((field) => field.key);
    return { key, title, tag, differs: tag !== '', fields, extraKeys, cells };
  });

  return { rows, ready: ready.map((slot) => slot.service), differCount: rows.filter((row) => row.differs).length };
}

/** Columns when the screen is at least 600 wide and each service gets 240; otherwise stacked (design E10). */
export function timelineForm(width: number, services: number): 'columns' | 'stacked' {
  return width >= 600 && width / Math.max(1, services) >= 240 ? 'columns' : 'stacked';
}
