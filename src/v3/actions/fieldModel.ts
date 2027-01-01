import { uniqueKeylessPairs } from '@/lib/v3/songs/titleKey';
import { htmlToPlainText } from '@/lib/richText';
import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type PlanActivity,
  type PlanFieldKind,
  type ServicePlan,
} from '@/lib/v3/plan/types';
import { normalizeFieldValue } from '@/lib/v3/plan/fields';
import { SECTION_FIELD_KEY, sectionToStored } from '@/lib/v3/plan/sections';
import { sectionWords } from '@/lib/v3/sections/change/words';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { formatDuration } from '@/v3/workspace/model';

/** Rock attribute keys that hold an activity's free-text detail (planModel reads the same two). */
export const DETAIL_KEYS = ['DESCRIPTION', 'DETIAL'];

/** One editable field of an activity, in the form compare, copy and export read it. */
export interface PlanFieldValue {
  /** Canonical Rock key, the one saveField takes. */
  key: string;
  /** What the person sees: "Duration", "Detail", "People", a team column's name. */
  label: string;
  kind: PlanFieldKind;
  /** The value as stored (rich text HTML, "42", a people string). Written back as is when copying. */
  raw: string;
  /** Plain text for display and for deciding whether two values differ. */
  text: string;
}

export function plainText(html: string): string {
  return htmlToPlainText(html || '').replace(/\s+/g, ' ').trim();
}

/**
 * The compared fields of an activity: title, duration, the linked song, then every plan column (people,
 * detail, team notes). A song is only its id here (the plan carries no song titles), so two
 * activities linked to different songs differ and read "Song #id". The stored value comes from `activity.fields` when the plan carries it, else it is rebuilt from
 * the activity's own members.
 */
export function planFieldValues(plan: Pick<ServicePlan, 'columns'>, activity: PlanActivity): PlanFieldValue[] {
  const fields = activity.fields ?? {};
  const songRaw = fields[SONG_FIELD_KEY] ?? (activity.songItemId ? String(activity.songItemId) : '');
  const songId = normalizeFieldValue('song', songRaw);
  const out: PlanFieldValue[] = [
    { key: TITLE_FIELD_KEY, label: 'Title', kind: 'title', raw: fields[TITLE_FIELD_KEY] ?? activity.title, text: plainText(activity.title) || activity.titleText },
    {
      key: DURATION_FIELD_KEY,
      label: 'Duration',
      kind: 'duration',
      raw: fields[DURATION_FIELD_KEY] ?? String(activity.durationMinutes),
      text: formatDuration(Number(fields[DURATION_FIELD_KEY] ?? activity.durationMinutes) || 0),
    },
    { key: SONG_FIELD_KEY, label: 'Song', kind: 'song', raw: songRaw, text: songId ? `Song #${songId}` : '' },
  ];
  // Only where a key is stored, so activities without one read as before. After the song, which is written first.
  const songKeys = fields[SONG_KEYS_FIELD_KEY] ?? activity.songKeys ?? '';
  if (songKeys) out.push({ key: SONG_KEYS_FIELD_KEY, label: 'Song key', kind: 'songKeys', raw: songKeys, text: songKeys });
  const detailKey = plan.columns.find((col) => DETAIL_KEYS.includes(col.key))?.key;
  const personColumns = plan.columns.filter((col) => col.kind === 'person');
  for (const col of plan.columns) {
    if (col.kind === 'person') {
      const names = activity.people.find((cell) => cell.key === col.key)?.names ?? [];
      out.push({
        key: col.key,
        label: personColumns.length === 1 ? 'People' : col.name,
        kind: 'person',
        raw: fields[col.key] ?? names.join(', '),
        text: names.join(', '),
      });
    } else {
      const own = col.key === detailKey ? activity.detail : (activity.teamNotes.find((note) => note.key === col.key)?.value ?? '');
      const raw = fields[col.key] ?? own;
      out.push({ key: col.key, label: col.key === detailKey ? 'Detail' : col.name, kind: 'richText', raw, text: plainText(raw) });
    }
  }
  // Only a heading has it. Its words are relative to the runsheet's own start, so the same stored
  // value in two services does not read as a difference.
  if (activity.section) {
    const raw = fields[SECTION_FIELD_KEY] ?? sectionToStored(activity.section);
    out.push({ key: SECTION_FIELD_KEY, label: 'Section time', kind: 'section', raw, text: sectionWords(raw) });
  }
  return out;
}

/** The title an activity is matched by: plain text, lower case, single spaces. */
export function matchTitle(activity: Pick<PlanActivity, 'titleText' | 'title'>): string {
  return (activity.titleText || plainText(activity.title)).toLowerCase().replace(/\s+/g, ' ').trim();
}

/** What two plans' rows are paired on: a heading only ever pairs with a heading. */
export function pairKey(activity: Pick<PlanActivity, 'titleText' | 'title' | 'section'>, heading = Boolean(activity.section)): string {
  // A control character no title can hold, so no typed title collides with a heading's key.
  return `${heading ? '\x01' : ''}${matchTitle(activity)}`;
}

export interface ActivityPair {
  here: PlanActivity | null;
  there: PlanActivity | null;
}

/**
 * Pairs the activities of two plans by title and kind, the k-th activity of a repeated title with the k-th
 * on the other side. Unpaired activities come back with the other side null; activities of the first
 * plan keep their order, those only in the second follow.
 */
export function pairActivities(here: readonly PlanActivity[], there: readonly PlanActivity[]): ActivityPair[] {
  const pool = new Map<string, PlanActivity[]>();
  for (const activity of there) {
    const key = pairKey(activity);
    pool.set(key, [...(pool.get(key) ?? []), activity]);
  }
  const used = new Set<number>();
  const pairs: ActivityPair[] = here.map((activity) => {
    const match = pool.get(pairKey(activity))?.shift() ?? null;
    if (match) used.add(match.id);
    return { here: activity, there: match };
  });
  const unmatchedHere = pairs.filter((pair) => !pair.there).map((pair) => pair.here!);
  const unmatchedThere = there.filter((activity) => !used.has(activity.id));
  const keyless = uniqueKeylessPairs(here, there, new Set(unmatchedHere), new Set(unmatchedThere), (activity) =>
    `${activity.section ? '\x01' : ''}${activity.titleText || plainText(activity.title)}`,
    (name) => name.toLowerCase().replace(/\s+/g, ' ').trim());
  for (const pair of pairs) {
    const match = pair.here && keyless.get(pair.here);
    if (match) { pair.there = match; used.add(match.id); }
  }
  for (const activity of there) if (!used.has(activity.id)) pairs.push({ here: null, there: activity });
  return pairs;
}

