/**
 * The song library as Runsheet reads it: the answers of the actions in src/server-actions/v3/songs/.
 * A song's `key` is its original key. The key of a service is `SongService.key`.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { SheetMusicLink, SongSection } from '@/types/Song';

export type MissingDetail = 'artist' | 'original key' | 'BPM' | 'time' | 'CCLI' | 'themes' | 'lyrics';

/** One row of the library. It carries no lyrics. */
export interface LibrarySong {
  id: number;
  title: string;
  artist?: string;
  /** The original key, as typed. */
  key?: string;
  bpm?: string;
  time?: string;
  ccli?: string;
  themes: string[];
  /** YYYY-MM-DD */
  added?: string;
  archived: boolean;
  /** The details not filled in. Only for people who can edit runsheets. */
  missing?: MissingDetail[];
  /** The title is in the library more than once. Only for people who can edit runsheets. */
  double?: true;
}

/** One song with everything its page shows. */
export interface SongPage extends LibrarySong {
  /** YYYY-MM-DD, when it was last changed. */
  changed?: string;
  sections: SongSection[];
  sheets: SheetMusicLink[];
  youtubeUrl?: string;
}

/** An action that could not answer: refused, not found, or Rock could not be read. */
export interface SongRefusal {
  ok: false;
  error: string;
  notFound?: true;
}

export type LibraryAnswer = { ok: true; songs: LibrarySong[]; canEdit: boolean } | SongRefusal;

/** The words of each song's lyrics, in lower case, by song id. A song with no lyrics is not in it. */
export type LibraryWordsAnswer = { ok: true; words: Record<number, string> } | SongRefusal;

export type SongAnswer = { ok: true; song: SongPage; canEdit: boolean } | SongRefusal;

/** How often one song was sung, counting only services the person may see. */
export interface SongUsageSummary {
  /** Services it was sung in. */
  sung: number;
  /** Services it is coming in. */
  coming: number;
  /** The last service it was sung in. A Global service has no campus. */
  last?: { date: string; campus: RunsheetCampusCode | null };
}

/** A song that is not in `usage` was never sung and is in no coming service. */
export type SongUsageAnswer = { ok: true; usage: Record<number, SongUsageSummary> } | SongRefusal;

export interface SongService {
  serviceId: number;
  /** YYYY-MM-DD */
  date: string;
  campus: RunsheetCampusCode | null;
  /** As the Services list shows it, e.g. "9AM". */
  time: string;
  name: string;
  /** The key or keys played, as "G" or "Bb-B-C". Absent when none is on record. */
  key?: string;
}

export interface SongHistory {
  last?: SongService;
  /** Keys of past services, most played first. */
  keys: Array<{ key: string; count: number; original: boolean }>;
  /** Past services with no key on record. */
  unrecorded: number;
  /** Soonest first. */
  coming: SongService[];
  /** Newest first. */
  past: SongService[];
}

export type SongHistoryAnswer = { ok: true; history: SongHistory } | SongRefusal;
