import { removeKeyNote } from '@/lib/v3/songs/backfill/plan';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import { SONG_FIELD_KEY, TITLE_FIELD_KEY, type PlanActivity } from '@/lib/v3/plan/types';

export type ServiceKeySource = 'stored' | 'title' | 'none';

export interface ServiceKeys {
  keys: string[];
  /** Joined with plain hyphens, e.g. "Bb-B". Empty when none. */
  text: string;
  source: ServiceKeySource;
  /** Exact key note substring inside `titleText` when `source === 'title'`. */
  note?: string;
}

/** Splits a stored key string ("Bb-B-C") into its ordered keys. */
export function splitSongKeys(value: string | undefined): string[] {
  if (!value) return [];
  return value.split('-').map((key) => key.trim()).filter(Boolean);
}

/** Enharmonic mappings for keys accepted by `titleKeys` that sit outside the 28-key list. */
const ENHARMONIC_KEYS: Readonly<Record<string, string>> = {
  Cb: 'B',
  'D#': 'Eb',
  'E#': 'F',
  Fb: 'E',
  'G#': 'Ab',
  'A#': 'Bb',
  'B#': 'C',
  Cbm: 'Bm',
  Dbm: 'C#m',
  'E#m': 'Fm',
  Fbm: 'Em',
  Gbm: 'F#m',
  'A#m': 'Bbm',
  'B#m': 'Cm',
};

/** Maps a key outside the 28-key list to the same pitch inside it (e.g. A# -> Bb, Dbm -> C#m). */
export function normalizeSongKey(key: string): string {
  return ENHARMONIC_KEYS[key] ?? key;
}

/** Normalizes every key in a played-order list into the 28-key list. */
export function normalizeSongKeys(keys: readonly string[]): string[] {
  return keys.filter(Boolean).map(normalizeSongKey);
}

/** Joins keys in played order with a plain hyphen. */
export function joinSongKeys(keys: readonly string[]): string {
  return keys.filter(Boolean).join('-');
}

/** Replaces the key at `index`, or appends when `index >= keys.length`. */
export function setKeyAt(keys: readonly string[], index: number, nextKey: string): string[] {
  if (index >= keys.length) return [...keys, nextKey];
  return keys.map((key, i) => (i === index ? nextKey : key));
}

/** Removes the key at `index`. */
export function removeKeyAt(keys: readonly string[], index: number): string[] {
  return keys.filter((_, i) => i !== index);
}

/**
 * Resolves the played key for an activity (final review H2):
 * reads the stored SONGKEYS value first, and the title only when none is stored.
 * Never returns the library song's key.
 */
export function currentServiceKeys(
  activity: Pick<PlanActivity, 'songKeys' | 'titleText'> & { fields?: Readonly<Record<string, string>> },
): ServiceKeys {
  const stored = (activity.songKeys ?? activity.fields?.[SONG_KEYS_FIELD_KEY] ?? '').trim();
  if (stored) {
    const keys = splitSongKeys(stored);
    if (keys.length > 0) return { keys, text: joinSongKeys(keys), source: 'stored' };
  }
  const parsed = titleKeys(activity.titleText ?? '');
  if (parsed && parsed.keys.length > 0) {
    const note = activity.titleText.slice(parsed.name.length).trimStart();
    return { keys: parsed.keys, text: parsed.text, source: 'title', ...(note ? { note } : {}) };
  }
  return { keys: [], text: '', source: 'none' };
}

/**
 * Removes the trailing key note from a stored title using T1's `removeKeyNote`,
 * preserving any other notes and HTML formatting. Returns null if it cannot be split cleanly.
 */
export function stripTitleKey(storedTitle: string, plainTitleText: string): string | null {
  const parsed = titleKeys(plainTitleText);
  if (!parsed) return null;
  const note = plainTitleText.slice(parsed.name.length).trimStart();
  if (!note) return null;
  return removeKeyNote(storedTitle, note);
}

/**
 * Builds the field writes for setting or clearing an activity's service key.
 * When no key is stored yet and the title carries a key note, setting, confirming, or clearing
 * the key moves the note out of the title in the same save/Undo step.
 */
export function keyEditWrites(
  activity: Pick<PlanActivity, 'title' | 'titleText' | 'songKeys'> & { fields?: Readonly<Record<string, string>> },
  nextKeys: string,
): Array<[field: string, value: string]> {
  const current = currentServiceKeys(activity);
  const normalized = nextKeys ? joinSongKeys(normalizeSongKeys(splitSongKeys(nextKeys))) : '';
  const writes: Array<[string, string]> = [[SONG_KEYS_FIELD_KEY, normalized]];
  if (current.source === 'title') {
    const storedTitle = activity.title ?? activity.fields?.[TITLE_FIELD_KEY] ?? activity.titleText;
    const stripped = stripTitleKey(storedTitle, activity.titleText);
    if (stripped !== null && stripped !== storedTitle) {
      writes.push([TITLE_FIELD_KEY, stripped]);
    }
  }
  return writes;
}

/** One song pick and any title cleanup belong to the same history step. */
export function songPickWrites(activity: PlanActivity, songId: number | string, enabled: boolean): Array<[string, string]> {
  const next = String(songId);
  const current = activity.songItemId == null ? '' : String(activity.songItemId);
  if (next === current) return [];
  const writes: Array<[string, string]> = [[SONG_FIELD_KEY, next]];
  if (enabled && current && currentServiceKeys(activity).source === 'title') {
    const title = activity.fields?.[TITLE_FIELD_KEY] ?? activity.title ?? activity.titleText;
    const stripped = stripTitleKey(title, activity.titleText);
    if (stripped !== null && stripped !== title) writes.push([TITLE_FIELD_KEY, stripped]);
  }
  return writes;
}
