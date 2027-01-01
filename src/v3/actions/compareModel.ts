import { sectionToStored } from '@/lib/v3/plan/sections';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import { setTimeText } from '@/v3/sections/read/classicTimes';
import { currentServiceKeys } from '@/v3/songs/key/model';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import { formatClock, formatDuration, matchesTeamView, peopleNames, teamView, type TeamViewId } from '@/v3/workspace/model';
import { DETAIL_KEYS, pairKey, plainText } from './fieldModel';
import { diffTokens, richTokens, textTokens, titleSimilarity, titleWords, tokText, type Tok, type TokDiff } from './richDiff';

/** How a service is named in compare: "Sunday Service", "11:00 AM", "today" or "Sun 13 Dec". */
export interface CompareService {
  channelId: number;
  title: string;
  time: string;
  day: string;
  /** Campus code ("MNL"), when the name has one. */
  campus?: string;
}

export type CompareSlot =
  | { service: CompareService; status: 'loading' }
  | { service: CompareService; status: 'failed' }
  | { service: CompareService; status: 'ready'; plan: ServicePlan };

export interface CompareField {
  key: string;
  label: string;
}

export interface OkCell {
  service: CompareService;
  status: 'ok';
  /** The activity's id in this service's own plan, for a link that opens it there. */
  activityId: number;
  start: string;
  title: string;
  /** Title words against the row's reference title; null on the reference itself. */
  titleDiff: TokDiff | null;
  /** "Runs before Offering" when this service runs the activity elsewhere in its order. */
  moved: string;
  /** Plain text per field key ('' when empty), for signatures and the old plain views. */
  values: Record<string, string>;
  /** Tokens per field key, formatting kept for rich text. */
  toks: Record<string, Tok[]>;
  /** Word difference from the reference service per field key; null on the reference. */
  diffs: Record<string, TokDiff | null>;
  /** True where the words differ from the reference service (the first that has the activity). */
  differs: Record<string, boolean>;
}

export type CompareCell =
  | { service: CompareService; status: 'loading' }
  | { service: CompareService; status: 'failed' }
  | { service: CompareService; status: 'missing' }
  | OkCell;

export interface CompareRow {
  key: string;
  /** The reference service's title. */
  title: string;
  /** "Differs", "Only in 11AM", "Not in 4PM", "Moved", "Likely the same". Empty when the activity matches. */
  tags: string[];
  differs: boolean;
  /** Paired by its place in the order with only partly the same title (design C7). */
  uncertain: boolean;
  titleDiffers: boolean;
  titleDisplayDiffers: boolean;
  /** Fields in display order: the core ones, then team notes. */
  fields: CompareField[];
  /** Keys of the team-note fields (not duration, people, song or detail). */
  extraKeys: string[];
  /** Per field key: the words are the same in every service that has the activity. */
  same: Record<string, boolean>;
  cells: CompareCell[];
  /** The cells that have the activity; the first is the reference. */
  present: OkCell[];
  /** At least one loaded service does not have the activity (design A1). */
  gap: boolean;
  /**
   * Set on a section heading (issue 255), which is not counted. It has no duration field. Each cell's
   * set time is in `values.setTime` ('' with none), marked in `differs.setTime` and `same.setTime`.
   */
  heading?: true;
}

export interface Comparison {
  rows: CompareRow[];
  /** Services that loaded; the first is the one values are marked against. */
  ready: CompareService[];
  /** Activities that differ. Section headings are not counted. */
  differCount: number;
}

export const CORE_FIELDS: readonly CompareField[] = [
  { key: 'duration', label: 'Duration' },
  { key: 'people', label: 'People' },
  { key: 'song', label: 'Songs' },
  { key: 'detail', label: 'Detail' },
];

/** Fields that read as rich text (formatting kept). */
const RICH = (key: string) => key === 'detail' || key === 'team' || key.startsWith('note:');

/** "11:00 AM" as "11AM", "6:30 PM" as "6:30PM" (Rico R2: no space before the meridian). */
export function compactTime(time: string): string {
  return time.replace(/:00(?=\s*[AP]M)/i, '').replace(/\s+(?=[AP]M)/i, '');
}

/**
 * A service in a tag, a phone label or a toggle: its time, the campus code before it when the
 * campus is not the first service's, and its day after it when the day is not (design C5, AC24).
 */
export function compactName(service: CompareService, reference: CompareService): string {
  const campus = service.campus && service.campus !== reference.campus ? service.campus : '';
  const day = service.day !== reference.day ? service.day : '';
  return [campus, compactTime(service.time), day].filter(Boolean).join(' ');
}

/** "11:00 AM today": a service named in a loading strip. */
export function shortName(service: CompareService): string {
  return [service.time, service.day].filter(Boolean).join(' ');
}

/** Rows keyed by title and kind; a repeated title is told apart by how many came before it. */
function keyed(activities: readonly PlanActivity[]): Array<{ key: string; activity: PlanActivity; heading: boolean }> {
  const seen = new Map<string, number>();
  return activities.map((activity) => {
    const title = pairKey(activity);
    const n = seen.get(title) ?? 0;
    seen.set(title, n + 1);
    return { key: title + '::' + n, activity, heading: Boolean(activity.section) };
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

/** Titles at least this alike pair as the same activity (Manger Throne (B) and (Bb): 0.89). */
export const SURE_MATCH = 0.6;
/** Below SURE_MATCH, titles this alike that share a word and sit at the same place pair as "Likely the same". */
export const LIKELY_MATCH = 0.2;

export type MatchConfidence = 'exact' | 'sure' | 'likely';

interface Entry {
  activity: PlanActivity;
  confidence: MatchConfidence;
  moved: string;
}

interface AlignedRow {
  /** A section heading's row. It only ever holds headings. */
  heading: boolean;
  /** Keys of every activity paired into this row, so a later service can match any of them exactly. */
  keys: Set<string>;
  entries: Map<number, Entry>;
}

function isSong(activity: PlanActivity): boolean {
  return !activity.section && (Boolean(activity.songItemId) || currentServiceKeys(activity).source === 'stored');
}

function titleOf(activity: PlanActivity, readKey = false): string {
  const title = activity.titleText || plainText(activity.title) || 'Untitled activity';
  return !activity.section && readKey ? (titleKeys(title)?.name ?? title) : title;
}

type Pair = { item: number; row: number };

/** A longest run of pairs whose row indexes increase: the pairs that did not move. */
function steadyPairs(pairs: readonly Pair[]): Pair[] {
  const tails: number[] = [];
  const prev: number[] = new Array(pairs.length).fill(-1);
  for (let i = 0; i < pairs.length; i += 1) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]].row < pairs[i].row) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const keep: Pair[] = [];
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.unshift(pairs[i]);
  return keep;
}

function longestWord(words: readonly string[], other: readonly string[]): boolean {
  return words.some((word) => word.length >= 3 && other.includes(word));
}

/**
 * Pairs each service's activities into rows (design C1). An exact title pairs first, wherever it
 * sits; one out of order is "Moved". Between two such anchors, titles that are mostly the same pair
 * as the same activity, and titles that share a word at the same place pair as "Likely the same".
 * Anything left is only in that service and sits after the activity it follows there.
 *
 * A section heading only ever pairs with a heading (issue 255). Activities are paired and judged
 * "Moved" as if there were no headings; headings then fit around them.
 */
export function alignServices(lists: ReadonlyArray<{ channelId: number; activities: readonly PlanActivity[] }>): AlignedRow[] {
  const rows: AlignedRow[] = [];
  for (const { channelId, activities } of lists) {
    const items = keyed(activities);
    const pairs: Pair[] = [];
    const usedRows = new Set<number>();
    items.forEach(({ key }, item) => {
      const row = rows.findIndex((r, index) => !usedRows.has(index) && r.keys.has(key));
      if (row >= 0) {
        pairs.push({ item, row });
        usedRows.add(row);
      }
    });
    items.forEach(({ activity, heading }, item) => {
      if (pairs.some((pair) => pair.item === item) || heading) return;
      const row = rows.findIndex((r, index) => {
        if (usedRows.has(index) || r.heading) return false;
        return [...r.entries.values()].some(({ activity: other }) =>
          (isSong(activity) || isSong(other)) &&
          pairKey({ ...activity, titleText: titleOf(activity, true) }) === pairKey({ ...other, titleText: titleOf(other, true) }),
        );
      });
      if (row >= 0) { pairs.push({ item, row }); usedRows.add(row); }
    });
    const inOrder = (list: Pair[]) => list.sort((a, b) => a.item - b.item);
    const steadyActivities = steadyPairs(pairs.filter((pair) => !items[pair.item].heading));
    const assigned = new Map<number, { row: number; confidence: MatchConfidence; moved: boolean }>();
    pairs.forEach((pair) => assigned.set(pair.item, { row: pair.row, confidence: 'exact', moved: true }));
    const stayed = (list: readonly Pair[]) => list.forEach((pair) => (assigned.get(pair.item)!.moved = false));
    stayed(steadyActivities);

    // Gaps between steady anchors: pair the unmatched of one kind by how alike their titles are.
    const pairAlike = (heading: boolean, between: readonly Pair[]): Pair[] => {
      const found: Pair[] = [];
      const anchors = [{ item: -1, row: -1 }, ...between, { item: items.length, row: rows.length }];
      for (let g = 0; g < anchors.length - 1; g += 1) {
        const from = anchors[g];
        const to = anchors[g + 1];
        const gapItems: number[] = [];
        for (let i = from.item + 1; i < to.item; i += 1) if (!assigned.has(i) && items[i].heading === heading) gapItems.push(i);
        const gapRows: number[] = [];
        for (let r = from.row + 1; r < to.row; r += 1) if (!usedRows.has(r) && rows[r].heading === heading) gapRows.push(r);
        if (!gapItems.length || !gapRows.length) continue;
        const options: Array<{ a: number; b: number; sim: number; place: number }> = [];
        gapItems.forEach((item, a) =>
          gapRows.forEach((row, b) => {
            const other = rows[row].entries.values().next().value!.activity;
            const readKey = isSong(items[item].activity) || isSong(other);
            const words = titleWords(titleOf(items[item].activity, readKey));
            const otherWords = titleWords(titleOf(other, readKey));
            const sim = titleSimilarity(words, otherWords);
            const place = Math.abs(a - b);
            if (sim >= SURE_MATCH || (sim >= LIKELY_MATCH && place === 0 && longestWord(words, otherWords))) options.push({ a, b, sim, place });
          }),
        );
        options.sort((x, y) => y.sim - x.sim || x.place - y.place);
        const taken: Array<{ a: number; b: number }> = [];
        for (const option of options) {
          if (taken.some((t) => t.a === option.a || t.b === option.b || (t.a < option.a) !== (t.b < option.b))) continue;
          taken.push(option);
          const row = gapRows[option.b];
          usedRows.add(row);
          assigned.set(gapItems[option.a], { row, confidence: option.sim >= SURE_MATCH ? 'sure' : 'likely', moved: false });
          found.push({ item: gapItems[option.a], row });
        }
      }
      return found;
    };

    // Activities first. A heading then kept its place when it sits between the same ones that did.
    const kept = inOrder([...steadyActivities, ...pairAlike(false, steadyActivities)]);
    const steadyHeadings = steadyPairs(
      pairs.filter((pair) => items[pair.item].heading && kept.every((other) => other.item < pair.item === other.row < pair.row)),
    );
    stayed(steadyHeadings);
    pairAlike(true, inOrder([...kept, ...steadyHeadings]));

    // Moved notes name the neighbour in this service's own order: an activity, unless there are only headings.
    const movedNote = (item: number): string => {
      const onlyHeadings = items.every((other, i) => i === item || other.heading);
      const named = (other: (typeof items)[number]) => onlyHeadings || !other.heading;
      const next = items.slice(item + 1).find(named);
      if (next) return 'Runs before ' + titleOf(next.activity);
      const before = items.slice(0, item).reverse().find(named);
      return before ? 'Runs after ' + titleOf(before.activity) : '';
    };

    const rowOf = new Map<number, AlignedRow>();
    assigned.forEach((match, item) => rowOf.set(item, rows[match.row]));
    let previous: AlignedRow | null = null;
    items.forEach(({ key, activity, heading }, item) => {
      const match = assigned.get(item);
      let row = rowOf.get(item);
      if (!row || !match) {
        row = { heading, keys: new Set([key]), entries: new Map() };
        rows.splice(previous ? rows.indexOf(previous) + 1 : 0, 0, row);
        row.entries.set(channelId, { activity, confidence: 'exact', moved: '' });
      } else {
        row.keys.add(key);
        row.entries.set(channelId, { activity, confidence: match.confidence, moved: match.moved ? movedNote(item) : '' });
      }
      if (!match?.moved) previous = row;
    });
  }
  return rows;
}

function isDetailKey(key: string): boolean {
  return DETAIL_KEYS.includes(key.toUpperCase());
}

/** Team notes with something in them, keyed by upper-case Rock key. */
function teamNotes(activity: PlanActivity): Map<string, string> {
  const notes = new Map<string, string>();
  for (const note of activity.teamNotes) {
    if (isDetailKey(note.key)) continue;
    if (plainText(note.value)) notes.set(note.key.toUpperCase(), note.value);
  }
  return notes;
}

/**
 * Lines up 1 to 4 services activity by activity (design C1) and diffs every value word by word
 * against the first service that has the activity (C2). Start times are shown and never compared
 * (C3). A team view compares the duration and that team's note (Platform: the people) only.
 */
export function buildComparison(
  slots: readonly CompareSlot[],
  viewId: TeamViewId,
  songTitle: (songId: number) => string,
): Comparison {
  const view = teamView(viewId);
  const ready = slots.filter((slot): slot is Extract<CompareSlot, { status: 'ready' }> => slot.status === 'ready');
  const aligned = alignServices(ready.map((slot) => ({ channelId: slot.service.channelId, activities: slot.plan.activities })));
  const labels = new Map<string, string>();
  for (const slot of ready) for (const col of slot.plan.columns) labels.set(col.key.toUpperCase(), col.name);
  const reference = ready[0]?.service;

  const rows = aligned.map((aligned, index): CompareRow => {
    const found = slots.map((slot) => ({ slot, entry: slot.status === 'ready' ? aligned.entries.get(slot.service.channelId) : undefined }));
    const withActivity = found.filter((f) => f.entry);
    const songRow = withActivity.some(({ entry }) => isSong(entry!.activity));
    const referenceActivity = withActivity[0]?.entry?.activity;
    const notes = new Map(withActivity.map((f) => [f.slot.service.channelId, teamNotes(f.entry!.activity)]));

    let fields: CompareField[];
    if (view.id === 'all') {
      const extra = [...new Set(withActivity.flatMap((f) => [...notes.get(f.slot.service.channelId)!.keys()]))];
      fields = [...CORE_FIELDS, ...extra.map((k) => ({ key: 'note:' + k, label: labels.get(k) ?? k }))];
    } else if (view.id === 'platform') {
      fields = [CORE_FIELDS[0], CORE_FIELDS[1]];
    } else {
      fields = [CORE_FIELDS[0], { key: 'team', label: view.label }];
    }
    if (!fields.some((field) => field.key === 'song') && songRow && withActivity.some(({ entry }) => currentServiceKeys(entry!.activity).text)) fields.push(CORE_FIELDS[2]);
    const { heading } = aligned;
    // A heading takes no time of its own: its set time stands where an activity has a length.
    if (heading) fields = fields.filter((field) => field.key !== 'duration');

    const rawOf = (channelId: number, activity: PlanActivity, field: string, readKey: boolean): string => {
      if (field === 'duration') return formatDuration(activity.durationMinutes);
      if (field === 'people') return peopleNames(activity).join(', ');
      if (field === 'song') {
        const song = activity.songItemId === null ? '' : songTitle(activity.songItemId);
        const key = readKey && !activity.section ? currentServiceKeys(activity).text : '';
        return [song, key ? `(${key})` : ''].filter(Boolean).join(' ');
      }
      if (field === 'detail') return activity.detail;
      if (field === 'team') return activity.teamNotes.find((n) => matchesTeamView(n.key, view))?.value ?? '';
      return notes.get(channelId)?.get(field.slice('note:'.length)) ?? '';
    };

    let refToks: Record<string, Tok[]> = {};
    let refSetTime = '';
    const present: OkCell[] = [];
    const cells = found.map(({ slot, entry }): CompareCell => {
      if (slot.status !== 'ready') return { service: slot.service, status: slot.status };
      if (!entry) return { service: slot.service, status: 'missing' };
      const { activity } = entry;
      const isRef = present.length === 0;
      const readKey = isRef ? songRow : Boolean(referenceActivity && (isSong(referenceActivity) || isSong(activity)));
      const values: Record<string, string> = {};
      const toks: Record<string, Tok[]> = {};
      const diffs: Record<string, TokDiff | null> = {};
      const differs: Record<string, boolean> = {};
      for (const field of fields) {
        const raw = rawOf(slot.service.channelId, activity, field.key, readKey);
        toks[field.key] = RICH(field.key) ? richTokens(raw) : textTokens(raw);
        values[field.key] = RICH(field.key) ? plainText(raw) : raw;
        const referenceTokens = field.key === 'song' && referenceActivity
          ? textTokens(rawOf(withActivity[0].slot.service.channelId, referenceActivity, field.key, readKey))
          : (refToks[field.key] ?? []);
        diffs[field.key] = isRef ? null : diffTokens(referenceTokens, toks[field.key]);
        differs[field.key] = Boolean(diffs[field.key]?.changed);
      }
      if (activity.section) {
        // Compared as stored, where an end is minutes after that runsheet's own start.
        const stored = sectionToStored(activity.section);
        if (isRef) refSetTime = stored;
        values.setTime = setTimeText(activity.section, slot.plan.serviceStartMinutes);
        differs.setTime = stored !== refSetTime;
      }
      const title = titleOf(activity, readKey);
      const titleToks = textTokens(title);
      if (isRef) {
        refToks = toks;
      }
      const cell: OkCell = {
        service: slot.service,
        status: 'ok',
        activityId: activity.id,
        start: formatClock(activity.plannedStartMinutes),
        title,
        titleDiff: isRef ? null : diffTokens(textTokens(titleOf(referenceActivity!, readKey)), titleToks),
        moved: entry.moved,
        values,
        toks,
        diffs,
        differs,
      };
      present.push(cell);
      return cell;
    });

    const same: Record<string, boolean> = {};
    for (const field of fields) same[field.key] = !present.some((cell) => cell.differs[field.key]);
    if (present.some((cell) => cell.values.song !== present[0]?.values.song)) same.song = false;
    if (heading) same.setTime = !present.some((cell) => cell.differs.setTime);
    const titleDiffers = present.some((cell) => cell.titleDiff?.changed);
    const uncertain = withActivity.some((f) => f.entry!.confidence === 'likely');
    const moved = present.some((cell) => cell.moved);
    const fieldDiffers = present.some((cell) => Object.values(cell.differs).includes(true));

    const loaded = cells.filter((cell) => cell.status === 'ok' || cell.status === 'missing');
    const missing = loaded.filter((cell) => cell.status === 'missing');
    const tags: string[] = [];
    if (reference && missing.length > 0 && present.length === 1 && loaded.length > 1) tags.push('Only in ' + compactName(present[0].service, reference));
    else if (reference && missing.length > 0) tags.push('Not in ' + missing.map((cell) => compactName(cell.service, reference)).join(', '));
    else {
      if (uncertain) tags.push('Likely the same');
      if (moved) tags.push('Moved');
      if (fieldDiffers || (titleDiffers && !uncertain)) tags.push('Differs');
    }

    const extraKeys = fields.filter((field) => field.key.startsWith('note:') || field.key === 'team').map((field) => field.key);
    return {
      key: [...aligned.keys][0] + '#' + index,
      title: present[0]?.title ?? 'Untitled activity',
      tags,
      differs: tags.length > 0,
      uncertain,
      titleDiffers,
      titleDisplayDiffers: present.some((cell) => cell.title !== present[0]?.title),
      fields,
      extraKeys,
      same,
      cells,
      present,
      gap: missing.length > 0,
      ...(heading ? { heading: true as const } : {}),
    };
  });

  return { rows, ready: ready.map((slot) => slot.service), differCount: rows.filter((row) => row.differs && !row.heading).length };
}

/** A grouping key for phone rows: services whose differing fields read the same share one row (AC19). */
export function differenceSignature(row: CompareRow, cell: OkCell): string {
  const keys = row.fields.filter((field) => !row.same[field.key]).map((field) => field.key);
  return [...keys.map((key) => tokText(cell.toks[key] ?? [])), cell.moved, row.present.length > 2 ? cell.title : ''].join('|');
}

/** Columns from 720 wide, stacked below (design responsive rules). */
export function timelineForm(width: number): 'columns' | 'stacked' {
  return width >= 720 ? 'columns' : 'stacked';
}
