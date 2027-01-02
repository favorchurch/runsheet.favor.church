/**
 * The made-up songs of the stamped mock (issue 669), for the S669 fixture screens and the tests.
 * The generator is the mock's own, so built and stamped pictures hold the same rows. Nothing here is
 * real, and nothing reads Rock.
 */
import { changedDetails, emptySong, sameDetail, type EditableSong, type SongChanges } from '@/lib/v3/songs/edit';
import { doubleIds, lyricWords, toLibrarySong } from '@/lib/v3/songs/library';
import { asArtistsQuery, pageOfArtists, asSongsQuery, pageOfSongs, twinOf, usageOfSongs } from '@/lib/v3/songs/query';
import type { SongEditing } from '../edit/SongForm';
import type { ArtistsPageAnswer, ArtistsQuery, LibrarySong, MissingDetail, SongHistory, SongPage, SongsPageAnswer, SongsQuery, SongUsageSummary } from '@/lib/v3/songs/types';
import { historyOf, type SongUse } from '@/lib/v3/songs/usage';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { SheetMusicLink, SongDetails, SongSection } from '@/types/Song';

export const FIXTURE_TODAY = '2026-12-31';
const MANY_FROM = 5000;
/** 9:41AM in Manila on the fixtures' day. */
export const FIXTURE_NOW = new Date('2026-12-31T09:41:00+08:00');

type Row = [string, string | undefined, string | undefined, string | undefined, string | undefined, string | undefined, string];
// title, artist, original key, BPM, time, CCLI, themes
const ROWS: Row[] = [
  ['All My Days', 'Harbor Street', 'G', '72', '4/4', '7104412', 'Trust, Devotion'],
  ['Anchor Deep', 'Northfield Collective', 'D', undefined, undefined, '7098821', 'Hope'],
  ['Bright Morning', 'Harbor Street', 'A', '128', '4/4', '7110034', 'Praise, Joy'],
  ['Come and See', 'Lantern House', 'E', undefined, undefined, '7087716', 'Invitation'],
  ['Even in the Valley', 'Northfield Collective', 'Bb', '68', '6/8', '7120951', 'Trust, Lament'],
  ['Every Table', 'Lantern House', 'C', undefined, undefined, '7093340', 'Communion'],
  ['Faithful Through It All', 'Cedar Row', 'G', undefined, undefined, '7101187', 'Thanksgiving'],
  ['Faithful Through It All', 'Cedar Row Music', undefined, undefined, undefined, undefined, ''],
  ['Glory in the Highest Place', 'Harbor Street', 'F', '140', '4/4', '7077302', 'Christmas, Praise'],
  ['Hold Fast', 'Cedar Row', 'D', undefined, undefined, '7115520', 'Trust'],
  ['House of Mercy', 'Northfield Collective', 'A', '76', '4/4', '7099003', 'Mercy, Communion'],
  ['I Will Wait', 'Lantern House', undefined, undefined, undefined, '7083390', 'Hope'],
  ['Joy Has Come', 'Harbor Street', 'B', '132', '4/4', '7124478', 'Joy, Christmas'],
  ['Kind Shepherd', 'Cedar Row', 'E', undefined, '3/4', '7090215', 'Devotion'],
  ['Light of the City', 'Northfield Collective', 'C', undefined, undefined, '7106694', 'Mission'],
  ['Morning by Morning', 'Lantern House', 'G', '84', '4/4', '7112209', 'Thanksgiving, Devotion'],
  ['Morning by Morning', 'Lantern House', 'A', undefined, undefined, '7112209', 'Thanksgiving'],
  ['Morning By Morning (Live)', undefined, 'G', undefined, undefined, undefined, ''],
  ['Name Above', 'Harbor Street', 'D', undefined, undefined, '7095561', 'Praise'],
  ['Nothing Between', 'Cedar Row', 'F#m', '64', '4/4', '7088147', 'Lament, Prayer'],
  ['Only You Remain', 'Northfield Collective', 'Ab', undefined, undefined, undefined, 'Devotion'],
  ['Open the Gates', 'Harbor Street', 'E', '136', '4/4', '7118832', 'Praise, Opening'],
  ['Quiet Waters', 'Lantern House', 'C', '60', '6/8', '7091126', 'Prayer, Rest'],
  ['Rest in This', undefined, undefined, undefined, undefined, undefined, ''],
  ['River Wide', 'Cedar Row', 'G', undefined, undefined, '7102245', 'Baptism'],
  ['Sing It Out', 'Harbor Street', 'A', '144', '4/4', '7126610', 'Praise, Youth'],
  ['Steady Hands', 'Northfield Collective', 'D', undefined, undefined, '7108873', 'Trust'],
  ['Table of Grace', 'Lantern House', 'F', '70', '4/4', '7094402', 'Communion, Mercy'],
  ['The Long Way Home', 'Cedar Row', 'Em', undefined, undefined, '7081159', 'Invitation'],
  ['This Is the Day We Have Waited For All Year Long', 'Harbor Street and the Northfield Collective Choir', 'Eb', '118', '4/4', '7129987', 'Christmas, Joy, Praise, Opening'],
  ['Under Your Wings', 'Northfield Collective', 'B', undefined, undefined, '7097730', 'Rest'],
  ['Unfailing', 'Cedar Row', 'G', '74', '4/4', '7113318', 'Trust, Thanksgiving'],
  ['Unfailing', 'Cedar Row', 'G', undefined, undefined, '7113318', 'Trust'],
  ['We Are Sent', 'Lantern House', 'D', '126', '4/4', '7121046', 'Mission, Closing'],
  ['Where You Lead', 'Harbor Street', 'C', undefined, undefined, '7086625', 'Devotion'],
  ['Wide Open Heaven', 'Northfield Collective', 'A', undefined, undefined, '7119204', 'Praise'],
  ['With Every Breath', 'Cedar Row', 'E', '80', '4/4', '7105537', 'Devotion, Prayer'],
  ['Yours Forever', 'Lantern House', 'G', undefined, undefined, '7092918', 'Closing'],
];

const VERSE = 'First light over the harbour wall\nI lift my eyes, I hear the call\nEvery shadow has to move\nWhen the morning speaks of you';
const CHORUS = 'You are near, you are near\nIn the quiet, in the fear\nAll my days are held right here\nYou are near';
const SECTIONS: SongSection[] = [
  { title: 'Verse 1', content: VERSE },
  { title: 'Chorus', content: CHORUS },
  { title: 'Verse 2', content: 'Made-up second verse line one\nMade-up second verse line two\nA third line for the mock\nAnd a last one to close' },
  { title: 'Bridge', content: 'Made-up bridge, sung twice\nMade-up bridge, sung twice' },
];

/** The few made-up songs with a band or performer: most have none. */
const PERFORMERS: Record<string, string> = {
  'All My Days': 'Tidewater Worship',
  'Bright Morning': 'Tidewater Worship',
  'Even in the Valley': 'The Night Watch Collective and Friends of the Harbor Choir',
};

/** Archived already, as three songs of the real library are. */
const ARCHIVED = ['Come and See', 'The Long Way Home', 'Light of the City'];
const NEVER_SUNG = ['Rest in This', 'Only You Remain', 'Morning By Morning (Live)'];
const SUNG_TIMES: Record<RunsheetCampusCode, string[]> = { MNL: ['9AM', '11AM', '4PM'], BNE: ['10AM'], SEL: ['11AM', '2PM'] };
const KEYS_UP: Record<string, string[]> = {
  G: ['G', 'A', 'G', 'F'],
  A: ['A', 'G', 'A', 'Bb-B'],
  D: ['D', 'E', 'D', 'C'],
  E: ['E', 'D', 'E'],
  C: ['C', 'D', 'C'],
  F: ['F', 'G'],
  B: ['B', 'A', 'Bb-B-C'],
  Bb: ['Bb', 'A'],
  Eb: ['Eb', 'D'],
};

interface Use extends SongUse {
  songId: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

function random(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

interface Seed {
  songs: LibrarySong[];
  sections: Map<number, SongSection[]>;
  sheets: Map<number, SheetMusicLink[]>;
  youtube: Map<number, string>;
  changed: Map<number, string>;
  uses: Use[];
}

function seed(): Seed {
  const next = random(669);
  const sections = new Map<number, SongSection[]>();
  const sheets = new Map<number, SheetMusicLink[]>();
  const youtube = new Map<number, string>();
  const changed = new Map<number, string>();
  const songs = ROWS.map(([title, artist, key, bpm, time, ccli, themes], i): LibrarySong => {
    const id = 1001 + i;
    sections.set(id, title === 'Rest in This' || !artist ? [] : SECTIONS);
    sheets.set(
      id,
      key && i % 3 !== 1
        ? [
            { label: 'Chord chart', url: `https://files.example/chart-${i}.pdf` },
            ...(i % 4 === 0 ? [{ label: 'Vocal parts', url: `https://files.example/vocals-${i}.pdf` }] : []),
          ]
        : [],
    );
    if (bpm) youtube.set(id, 'https://www.youtube.com/watch?v=M7lc1UVf-VE');
    if (i % 4 === 0) changed.set(id, `2026-12-0${1 + (i % 8)}`);
    return {
      id,
      title,
      artist,
      ...(PERFORMERS[title] ? { performer: PERFORMERS[title] } : {}),
      key,
      bpm,
      time,
      ccli,
      themes: themes ? themes.split(', ') : [],
      added: '202' + (4 + (i % 3)) + '-' + pad(1 + ((i * 5) % 12)) + '-' + pad(1 + ((i * 7) % 27)),
      archived: ARCHIVED.includes(title),
    };
  });
  const uses: Use[] = [];
  let serviceId = 5001;
  songs.forEach((song, i) => {
    const never = NEVER_SUNG.includes(song.title);
    const times = never ? 0 : song.bpm ? 6 + Math.floor(next() * 12) : 1 + Math.floor(next() * 6);
    const pool = (song.key && KEYS_UP[song.key]) || (song.key ? [song.key] : []);
    for (let k = 0; k < times; k += 1) {
      const back = Math.floor(next() * 96); // weeks back from today
      const date = new Date(Date.UTC(2026, 11, 27) - back * 7 * 864e5).toISOString().slice(0, 10);
      const campus: RunsheetCampusCode = next() < 0.62 ? 'MNL' : next() < 0.6 ? 'BNE' : 'SEL';
      const campusTimes = SUNG_TIMES[campus];
      // Same two draws as the mock so the rows match bit-for-bit.
      const key = back < 6 ? pool[Math.floor(next() * pool.length)] : next() < 0.45 ? pool[0] : undefined;
      const time = campusTimes[Math.floor(next() * campusTimes.length)];
      uses.push({ songId: song.id, serviceId: serviceId++, date, campus, time, name: 'Sunday Service', ...(key ? { key } : {}), past: true });
    }
    // A few songs are already planned.
    if (!never && !song.archived && i % 5 === 0) {
      uses.push({
        songId: song.id,
        serviceId: serviceId++,
        date: '2027-01-03',
        campus: 'MNL',
        time: i % 2 ? '11AM' : '9AM',
        name: 'Sunday Service',
        ...(song.key ? { key: song.key } : {}),
        past: false,
      });
    }
    if (!never && !song.archived && i % 9 === 2) {
      uses.push({
        songId: song.id,
        serviceId: serviceId++,
        date: '2027-01-10',
        campus: 'BNE',
        time: '10AM',
        name: 'Sunday Service',
        ...(song.key ? { key: song.key } : {}),
        past: false,
      });
    }
  });
  return { songs, sections, sheets, youtube, changed, uses };
}

const SEED = seed();

const facts = (song: LibrarySong): Array<[MissingDetail, unknown]> => [
  ['artist', song.artist],
  ['original key', song.key],
  ['BPM', song.bpm],
  ['time', song.time],
  ['CCLI', song.ccli],
  ['themes', song.themes.length],
  ['lyrics', SEED.sections.get(song.id)?.length],
];

/** The library as an editor or a reader gets it from the action. */
export function fixtureLibrary(canEdit: boolean, songs: LibrarySong[] = SEED.songs): LibrarySong[] {
  if (!canEdit) return songs.filter((song) => !song.archived);
  const doubles = doubleIds(songs);
  return songs.map((song) => ({
    ...song,
    missing: facts(song)
      .filter(([, value]) => !value)
      .map(([name]) => name),
    ...(doubles.has(song.id) ? { double: true as const } : {}),
  }));
}

/** The song at the end of `pagedLibrary`, A to Z: only its lyrics hold "cobalt". */
export const LAST_SONG: LibrarySong = { id: 9000, title: 'Zion Lantern', artist: 'Harbor Street', key: 'G', themes: ['Hope'], archived: false };
SEED.sections.set(LAST_SONG.id, [{ title: 'Verse 1', content: 'Cobalt bells above the harbour\nRing the evening home' }]);

/** One of the made-up songs, also of `manySongs` and `pagedLibrary`. */
function madeSong(songId: number): LibrarySong | undefined {
  if (songId === LAST_SONG.id) return LAST_SONG;
  if (songId >= MANY_FROM && songId < LAST_SONG.id) return manySongs(songId - MANY_FROM + 1)[songId - MANY_FROM];
  return SEED.songs.find((song) => song.id === songId);
}

/** One song page as `readSong` returns it. Archived songs open for everyone. */
export function fixtureSong(songId: number, canEdit: boolean): SongPage | undefined {
  const base = madeSong(songId);
  if (!base) return undefined;
  const doubles = canEdit ? doubleIds(SEED.songs) : new Set<number>();
  return {
    ...base,
    ...(canEdit
      ? {
          missing: facts(base)
            .filter(([, value]) => !value)
            .map(([name]) => name),
          ...(doubles.has(base.id) ? { double: true as const } : {}),
        }
      : {}),
    ...(SEED.changed.get(base.id) ? { changed: SEED.changed.get(base.id) } : {}),
    sections: SEED.sections.get(base.id) ?? [],
    sheets: SEED.sheets.get(base.id) ?? [],
    ...(SEED.youtube.get(base.id) ? { youtubeUrl: SEED.youtube.get(base.id) } : {}),
  };
}

/** One song as its form holds it (`readSongForm`). */
export function fixtureForm(songId: number): EditableSong | undefined {
  const page = fixtureSong(songId, true);
  if (!page) return undefined;
  const { title, artist = '', performer = '', key = '', bpm = '', time = '', ccli = '', themes, sections, youtubeUrl = '', sheets } = page;
  return { title, artist, performer, key, bpm, time, ccli, themes, sections, youtubeUrl, sheets };
}

function pageOf(id: number, form: EditableSong): SongPage {
  const filled = (value: string) => value || undefined;
  const song: SongPage = {
    id,
    title: form.title,
    artist: filled(form.artist),
    performer: filled(form.performer),
    key: filled(form.key),
    bpm: filled(form.bpm),
    time: filled(form.time),
    ccli: filled(form.ccli),
    themes: form.themes,
    added: fixtureSong(id, true)?.added ?? FIXTURE_TODAY,
    changed: FIXTURE_TODAY,
    archived: Boolean(madeSong(id)?.archived),
    sections: form.sections,
    sheets: form.sheets,
    youtubeUrl: filled(form.youtubeUrl),
  };
  const lacks: Array<[MissingDetail, unknown]> = [
    ['artist', song.artist],
    ['original key', song.key],
    ['BPM', song.bpm],
    ['time', song.time],
    ['CCLI', song.ccli],
    ['themes', song.themes.length],
    ['lyrics', song.sections.length],
  ];
  return { ...song, missing: lacks.filter(([, value]) => !value).map(([name]) => name) };
}

/** A stand-in for Rock that answers as `saveSong` and `addSong` do, and forgets everything on a reload. */
export function fixtureEditing({
  lost = 0,
  other,
  ms = 0,
  made = mockLibrary(),
}: {
  /** The library the titles are looked up in. */
  made?: MadeLibrary;
  /** So many saves get no answer first. */
  lost?: number;
  /** What someone else changes once the form is open. */
  other?: SongChanges;
  /** How long an answer takes. */
  ms?: number;
} = {}): SongEditing & { library: (made: MadeLibrary) => MadeLibrary } {
  const stored = new Map<number, EditableSong>();
  const added = new Map<string, number>();
  let left = lost;
  const held = (songId: number) => stored.get(songId) ?? fixtureForm(songId);
  const wait = () => new Promise((resolve) => setTimeout(resolve, ms));
  const store = (songId: number, form: EditableSong) => {
    stored.set(songId, form);
    return { ok: true as const, song: pageOf(songId, form), form };
  };
  /** The library with what was saved and added here. */
  const library = (made: MadeLibrary): MadeLibrary => {
    const songs = new Map(made.songs.map((song) => [song.id, song]));
    const words = { ...made.words };
    for (const [id, form] of stored) {
      songs.set(id, toLibrarySong(pageOf(id, form)));
      words[id] = lyricWords(form.sections);
    }
    return { ...made, songs: [...songs.values()], words };
  };
  return {
    library,
    title: async (title) => {
      const twin = twinOf(library(made).songs, title);
      return twin ? { ok: true, twin } : { ok: true };
    },
    form: async (songId) => {
      const form = held(songId);
      if (!form) return { ok: false, error: 'This song is not in the library.', notFound: true };
      if (other) stored.set(songId, { ...form, ...other });
      return { ok: true, form, ...(madeSong(songId)?.archived ? { archived: true } : {}) };
    },
    save: async (songId, base, next) => {
      await wait();
      if (left > 0) {
        left -= 1;
        throw new Error('No answer');
      }
      const now = held(songId) ?? emptySong();
      const changed = changedDetails(base, next).filter((detail) => !sameDetail(detail, next, now));
      const conflicts = changed.filter((detail) => !sameDetail(detail, base, now));
      if (conflicts.length) {
        return { ok: false, error: 'Someone else changed this song.', conflict: Object.fromEntries(conflicts.map((detail) => [detail, now[detail]])), when: '2 min ago' };
      }
      return store(songId, { ...now, ...next });
    },
    add: async (guid, song) => {
      await wait();
      if (left > 0) {
        left -= 1;
        throw new Error('No answer');
      }
      const id = added.get(guid) ?? 2001 + added.size;
      if (added.has(guid)) return store(id, stored.get(id)!);
      added.set(guid, id);
      return store(id, { ...emptySong(), ...song });
    },
  };
}

/** One song as the service's song sheet (`loadSong`) returns it. */
export function fixtureSongDetails(songId: number): SongDetails | null {
  const page = fixtureSong(songId, false);
  if (!page) return null;
  return {
    id: page.id,
    title: page.title,
    cleanTitle: page.title,
    artist: page.artist,
    key: page.key,
    bpm: page.bpm,
    timeSignature: page.time,
    ccli: page.ccli,
    themes: page.themes.join(', ') || undefined,
    rockUrl: `https://rock.favor.church/ContentChannelItem/${page.id}`,
    sheetMusicLinks: page.sheets,
    sections: page.sections,
    youtubeUrl: page.youtubeUrl,
  };
}

/** One song's history as `readSongHistory` returns it. */
export function fixtureHistory(songId: number): SongHistory | undefined {
  const song = SEED.songs.find((candidate) => candidate.id === songId);
  if (!song) return undefined;
  return historyOf(
    SEED.uses.filter((use) => use.songId === songId),
    song.key,
  );
}

/** `count` songs: the mock's, over and over, each title its own. */
export function manySongs(count: number): LibrarySong[] {
  return Array.from({ length: count }, (_, i) => {
    const song = SEED.songs[i % SEED.songs.length];
    const round = Math.floor(i / SEED.songs.length);
    return { ...song, id: MANY_FROM + i, title: round ? `${song.title} ${round + 1}` : song.title, archived: false };
  });
}

/** What the made-up server holds: the rows, the words of their lyrics and their numbers. */
export interface MadeLibrary {
  songs: LibrarySong[];
  words: Record<number, string>;
  usage: Record<number, SongUsageSummary>;
}

/** The mock's own songs. */
export function mockLibrary(): MadeLibrary {
  return { songs: SEED.songs, words: fixtureWords(), usage: fixtureUsage() };
}

/** `manySongs`, each copy with the words and the numbers of the song it is a copy of. */
export function manyLibrary(count: number): MadeLibrary {
  const { words, usage } = mockLibrary();
  const songs = manySongs(count);
  const ofCopies = <T,>(byId: Record<number, T>) =>
    Object.fromEntries(
      songs.flatMap((song, i) => {
        const value = byId[SEED.songs[i % SEED.songs.length].id];
        return value === undefined ? [] : [[song.id, value] as const];
      }),
    );
  return { songs, words: ofCopies(words), usage: ofCopies(usage) };
}

/** 120 songs, so three pages: `LAST_SONG` is the last of them A to Z. */
export function pagedLibrary(): MadeLibrary {
  const made = manyLibrary(119);
  return { ...made, songs: [...made.songs, LAST_SONG], words: { ...made.words, [LAST_SONG.id]: fixtureWords()[LAST_SONG.id] } };
}

const FIRST_NAMES = ['Ana', 'Ben', 'Carla', 'Dan', 'Ella', 'Felix', 'Grace', 'Hugo', 'Iris', 'Jonas'];
const LAST_NAMES = ['Alcaraz', 'Bright', 'Castillo', 'Dune', 'Ekström', 'Ferrer'];
const WRITERS = LAST_NAMES.flatMap((last) => FIRST_NAMES.map((first) => `${first} ${last}`));

/** 120 songs by 61 made-up people, several in one song, as Rock holds them: two pages of artists, and two songs with none. */
export function writtenLibrary(): MadeLibrary {
  const made = pagedLibrary();
  const line = (at: number) => {
    if (at < 2) return undefined;
    if (at < 6) return at % 2 ? 'Joe L. Barnes' : 'Joe L Barnes | Ana Alcaraz';
    return [...new Set([WRITERS[at % WRITERS.length], WRITERS[(at * 7) % 12]])].join(', ');
  };
  return { ...made, songs: made.songs.map((song, at) => ({ ...song, artist: line(at) })) };
}

/** One page of artists as `readArtistsPage` answers it. */
export function fixtureArtists(query: ArtistsQuery, made: MadeLibrary = mockLibrary()): Extract<ArtistsPageAnswer, { ok: true }> {
  return { ok: true, ...pageOfArtists(made, asArtistsQuery(query), made.usage) };
}

/** One page as `readSongsPage` answers it: the server's own rules over the made-up songs. */
export function fixturePage(canEdit: boolean, query: SongsQuery, made: MadeLibrary = mockLibrary()): Extract<SongsPageAnswer, { ok: true }> {
  const asked = asSongsQuery(query);
  const bySung = asked.sort === 'last' || asked.sort === 'most';
  const page = pageOfSongs({ songs: fixtureLibrary(true, made.songs), words: made.words }, asked, canEdit, bySung ? made.usage : undefined);
  return { ok: true, canEdit, ...page, ...(bySung ? { usage: usageOfSongs(made.usage, page.songs.map((song) => song.id)) } : {}) };
}

/** The numbers of these songs, as `readPageUsage` answers them. */
export function fixturePageUsage(songIds: number[], made: MadeLibrary = mockLibrary()) {
  return { ok: true as const, usage: usageOfSongs(made.usage, songIds) };
}

export function fixtureWords(): Record<number, string> {
  return Object.fromEntries([...SEED.sections].map(([id, sections]) => [id, lyricWords(sections)]).filter(([, words]) => words));
}

export function fixtureUsage(): Record<number, SongUsageSummary> {
  return Object.fromEntries(
    SEED.songs.flatMap((song) => {
      const mine = SEED.uses.filter((use) => use.songId === song.id).sort((a, b) => (a.date < b.date ? 1 : -1));
      if (!mine.length) return [];
      const past = mine.filter((use) => use.date <= FIXTURE_TODAY);
      const last = past[0] && { date: past[0].date, campus: past[0].campus };
      return [[song.id, { sung: past.length, coming: mine.length - past.length, ...(last ? { last } : {}) }]];
    }),
  );
}
