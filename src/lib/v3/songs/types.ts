/**
 * The song library as Runsheet reads it: the answers of the actions in src/server-actions/v3/songs/.
 * A song's `key` is its original key. The key of a service is `SongService.key`.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { SheetMusicLink, SongSection } from '@/types/Song';
import type { SongFacets, SongSort, SongsAddress } from '@/v3/songs/view';
import type { Artist } from './artists';
import type { EditableSong, SongChanges, SongErrors } from './edit';
import type { LetterPlaces } from './letters';

export type MissingDetail = 'artist' | 'original key' | 'BPM' | 'time' | 'CCLI' | 'themes' | 'lyrics';

/** One row of the library. It carries no lyrics. */
export interface LibrarySong {
  id: number;
  title: string;
  /** The songwriters. */
  artist?: string;
  /** The band or performer, "Artist" on screen. Most songs have none yet, so it is not a missing detail. */
  performer?: string;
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

/** What the Songs list asks the server for: the list part of its address, and which page. */
export type SongsQuery = Partial<Pick<SongsAddress, 'artist' | 'find' | 'key' | 'tempo' | 'theme' | 'sort' | 'missing' | 'archived'>> & {
  /** From 1. Past the end gives the last page. */
  page?: number;
};

/** One page of the library, searched, filtered and sorted over all of it. */
export type SongsPageAnswer =
  | {
      ok: true;
      canEdit: boolean;
      /** The rows of this page, at most 50. They carry no lyrics. */
      songs: LibrarySong[];
      /** How many songs fit the query. */
      total: number;
      page: number;
      /** At least 1. */
      pages: number;
      /** How many songs are in use, whatever is asked for. */
      songCount: number;
      /** The counts in the menus, over the whole library. */
      facets: SongFacets;
      /** The order the rows are in: A to Z when usage was needed and could not be read. */
      sort: SongSort;
      /** Where each letter starts, over every page. Only of a list in order of title. */
      letters?: LetterPlaces;
      /** Of the songs of this page, when the list is sorted by usage. Otherwise ask `readPageUsage`. */
      usage?: Record<number, SongUsageSummary>;
      usageFailed?: true;
    }
  | SongRefusal;

/** What the list of artists asks the server for. */
export interface ArtistsQuery {
  find?: string;
  /** From 1. Past the end gives the last page. */
  page?: number;
}

/** One page of the artists of the songs in use. */
export type ArtistsPageAnswer =
  | {
      ok: true;
      /** The rows of this page, at most 50. */
      artists: Artist[];
      /** How many rows fit the query. */
      total: number;
      page: number;
      /** At least 1. */
      pages: number;
      /** How many names there are, whatever is asked for. */
      artistCount: number;
      /** Where each letter starts, over every page. */
      letters: LetterPlaces;
      /** When songs were sung could not be read: the songs of each artist are by title. */
      usageFailed?: true;
    }
  | SongRefusal;

/** The song in use that already has this title, when there is one. */
export type SongTitleAnswer = { ok: true; twin?: Pick<LibrarySong, 'id' | 'title' | 'artist' | 'key'> } | SongRefusal;

export type SongAnswer = { ok: true; song: SongPage; canEdit: boolean } | SongRefusal;

/** `archived`: the song is not in use, so its form is not opened. */
export type SongFormAnswer = { ok: true; form: EditableSong; archived?: boolean } | SongRefusal;

/** A save or an add that was not done. */
export interface SongSaveRefusal extends SongRefusal {
  /** What is wrong, by detail. */
  fields?: SongErrors;
  /** What Rock holds now, for the details someone else changed. */
  conflict?: SongChanges;
  /** With `conflict`: how long ago the song was last changed, as "2 min ago". Rock does not say by whom. */
  when?: string;
}

/** The saved song: as its page shows it and as its form holds it. */
export type SongSaveAnswer = { ok: true; song: SongPage; form: EditableSong } | SongSaveRefusal;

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
