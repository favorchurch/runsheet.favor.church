/**
 * What the song backfill (runsheet 251) would change on one activity: the key typed in its title
 * becomes the song's stored key, and a title that names exactly one library song gets that song.
 * Anything with more than one reading is listed for a person, never chosen. Pure; relative imports
 * only (scripts run this through ts-node).
 */
import { htmlToPlainText } from '../../../richText';
import { cleanSongTitle } from '../../../songUtils';
import { SECTION_FIELD_KEY, parseSection } from '../../plan/sections';
import { titleKeys } from '../titleKey';

export const TITLE_KEY = 'ACTIVITYTITLE';
export const SONG_KEY = 'SONGITEMID';
export const SONG_KEYS_KEY = 'SONGKEYS';

const MAJOR = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR = ['Cm', 'C#m', 'Dm', 'D#m', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Abm', 'Am', 'Bbm', 'Bm'];
/** The 28 keys the app offers. */
export const SONG_KEY_LIST: ReadonlySet<string> = new Set([...MAJOR, ...MINOR]);

export interface LibrarySong {
  id: number;
  title: string;
}

export interface SourceActivity {
  id: number;
  /** Rock's own Title, the plain copy of the title field. */
  title: string;
  values: Record<string, string>;
}

/** One cell, in the shape the app's Save takes (DraftFieldChange). */
export interface FieldChange {
  itemId: number;
  field: string;
  baseValue: string | null;
  value: string;
}

export type UnclearReason =
  | 'several-library-songs'
  | 'no-library-song'
  | 'two-songs-in-title'
  | 'linked-song-does-not-fit'
  | 'linked-song-not-in-library'
  | 'several-keys-notes'
  | 'key-not-in-list'
  | 'key-written-another-way'
  | 'key-already-stored'
  | 'title-cannot-be-split';

export type ActivityPlan =
  | { kind: 'none' }
  | {
      kind: 'change';
      changes: FieldChange[];
      title: string;
      newTitle: string;
      keys: string | null;
      linked: LibrarySong | null;
      /** What the activity held when the list was made: the write run leaves one that no longer does. */
      before: { title: string; song: string; keys: string };
      /** Why a new link is thought right. 'name' alone is the weakest: the title equals a song's title. */
      evidence: 'already-linked' | 'key-in-title' | 'music-row' | 'name';
    }
  | { kind: 'unclear'; reason: UnclearReason; title: string; detail: string };

/** A title for comparing: no brackets, no case, no punctuation. */
export function comparableTitle(text: string): string {
  return cleanSongTitle(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’‘`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export interface SongIndex {
  byId: Map<number, LibrarySong>;
  byTitle: Map<string, LibrarySong[]>;
}

export function indexSongs(songs: LibrarySong[]): SongIndex {
  const byTitle = new Map<string, LibrarySong[]>();
  for (const song of songs) {
    const key = comparableTitle(song.title);
    if (key) byTitle.set(key, [...(byTitle.get(key) ?? []), song]);
  }
  return { byId: new Map(songs.map((song) => [song.id, song])), byTitle };
}

/** Every key note: "- Key C#" at the end, and each bracketed note that is only keys, wherever it stands. */
function keyNotes(text: string): Array<{ note: string; keys: string[] }> {
  const atEnd = titleKeys(text);
  const afterDash = atEnd && !atEnd.tail ? [{ note: text.slice(atEnd.name.length).trimStart(), keys: atEnd.keys }] : [];
  const inBrackets = Array.from(text.matchAll(/\([^()]*\)/g)).flatMap(([note]) => {
    const parsed = titleKeys(`x ${note}`);
    return parsed ? [{ note, keys: parsed.keys }] : [];
  });
  return [...inBrackets, ...afterDash];
}

const OTHER_KEY_FORMS = [
  /\bkey\b/i,
  /[([]\s*(?:in\s+)?[A-Ga-g][#b♯♭]?m?\s*[)\]]/,
  /\([^()]*(?:\bin|\bto|>|->)\s*[A-G][#b♯♭]?m?\b[^()]*\)/,
  /\(\s*[A-G][#b♯♭]?(?:m|maj|min|major|minor)?\s*(?:[/,&>]|major|minor|maj|min)[^()]*\)/i,
  /\s[-–|]\s*[A-G][#b♯♭]?m?$/,
];
const looksLikeAnotherKeyForm = (text: string) => OTHER_KEY_FORMS.some((form) => form.test(text));

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The stored title without the key note, its formatting kept. Null when that cannot be done exactly. */
export function removeKeyNote(stored: string, note: string): string | null {
  const at = stored.indexOf(note);
  if (at < 0 || stored.indexOf(note, at + 1) >= 0) return null;
  const before = stored.slice(0, at).replace(/(?:\s|&nbsp;)+$/i, '');
  const after = stored.slice(at + note.length);
  const next = before + after;
  const plain = htmlToPlainText(stored);
  return tidy(htmlToPlainText(next)) === tidy(plain.replace(note, ' ')) ? next : null;
}

/** Two or more library songs joined in one title, as "Song A / Song B". */
function namesSeveralSongs(text: string, songs: SongIndex): boolean {
  const parts = cleanSongTitle(text).split(/\s*[/+&,|]\s*|\s+(?:x|into|and)\s+|\s+[-–]\s+/i);
  return parts.filter((part) => songs.byTitle.has(comparableTitle(part))).length > 1;
}

const names = (songs: LibrarySong[]) => songs.map((song) => `${song.title} (${song.id})`).join(', ');

export function planActivity(row: SourceActivity, songs: SongIndex): ActivityPlan {
  const stored = row.values[TITLE_KEY] || row.title || '';
  const title = htmlToPlainText(stored);
  if (!title || row.title.startsWith('Roster:') || parseSection(row.values[SECTION_FIELD_KEY])) return { kind: 'none' };

  const unclear = (reason: UnclearReason, detail = ''): ActivityPlan => ({ kind: 'unclear', reason, title, detail });
  const rawSong = (row.values[SONG_KEY] ?? '').trim();
  const songId = Number.parseInt(rawSong, 10);
  const isLinked = songId > 0;
  /** A music activity whose song is not picked is stored as 0. */
  const isMusicRow = songId === 0;
  const storedKeys = (row.values[SONG_KEYS_KEY] ?? '').trim();
  const notes = keyNotes(title);
  const isOtherKeyForm = notes.length === 0 && looksLikeAnotherKeyForm(title);
  const name = notes.reduce((text, { note }) => text.replace(note, ' '), title);
  const fits = songs.byTitle.get(comparableTitle(name)) ?? [];

  let link: LibrarySong | null = null;
  if (isLinked) {
    const song = songs.byId.get(songId);
    if (!song) return unclear('linked-song-not-in-library', `song id ${songId}`);
    if (comparableTitle(song.title) !== comparableTitle(name)) return unclear('linked-song-does-not-fit', `linked: ${names([song])}`);
  } else if (fits.length > 1) {
    return unclear('several-library-songs', names(fits));
  } else if (fits.length === 1) {
    link = fits[0];
  } else if (namesSeveralSongs(name, songs)) {
    return unclear('two-songs-in-title');
  } else if (notes.length || isMusicRow || isOtherKeyForm) {
    return unclear('no-library-song', notes.length ? 'has a key in the title' : isMusicRow ? 'marked as music' : 'may have a key in the title');
  } else {
    return { kind: 'none' };
  }

  if (notes.length > 1) return unclear('several-keys-notes', notes.map(({ note }) => note).join(' '));
  if (isOtherKeyForm) return unclear('key-written-another-way');
  const note = notes[0];
  const outside = note?.keys.filter((key) => !SONG_KEY_LIST.has(key)) ?? [];
  if (outside.length) return unclear('key-not-in-list', outside.join(', '));
  if (note && storedKeys) return unclear('key-already-stored', `stored ${storedKeys}, title says ${note.keys.join('-')}`);
  // A Save that changes the song clears the stored key.
  if (link && storedKeys) return unclear('key-already-stored', `stored ${storedKeys}, which linking a song would clear`);
  const newStored = note ? removeKeyNote(stored, note.note) : stored;
  if (newStored === null) return unclear('title-cannot-be-split');

  const changes: FieldChange[] = [];
  // A music row stores "0", which the Save does not take for an empty song.
  if (link) changes.push({ itemId: row.id, field: SONG_KEY, baseValue: rawSong || null, value: String(link.id) });
  if (note) {
    changes.push({ itemId: row.id, field: SONG_KEYS_KEY, baseValue: null, value: note.keys.join('-') });
    changes.push({ itemId: row.id, field: TITLE_KEY, baseValue: stored, value: newStored });
  }
  if (!changes.length) return { kind: 'none' };
  return {
    kind: 'change',
    changes,
    title,
    newTitle: htmlToPlainText(newStored),
    keys: note ? note.keys.join('-') : null,
    linked: link,
    before: { title: stored, song: rawSong, keys: storedKeys },
    evidence: isLinked ? 'already-linked' : note ? 'key-in-title' : isMusicRow ? 'music-row' : 'name',
  };
}
