/**
 * The made-up songs of the stamped mock (issue 669), for the S669 fixture screens and the tests.
 * The generator is the mock's own, so built and stamped pictures hold the same rows. Nothing here is
 * real, and nothing reads Rock.
 */
import { doubleIds, lyricWords } from '@/lib/v3/songs/library';
import type { LibrarySong, MissingDetail, SongUsageSummary } from '@/lib/v3/songs/types';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { SongSection } from '@/types/Song';

export const FIXTURE_TODAY = '2026-12-31';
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

/** Archived already, as three songs of the real library are. */
const ARCHIVED = ['Come and See', 'The Long Way Home', 'Light of the City'];
const NEVER_SUNG = ['Rest in This', 'Only You Remain', 'Morning By Morning (Live)'];

interface Use {
  songId: number;
  date: string;
  campus: RunsheetCampusCode;
}

const pad = (n: number) => String(n).padStart(2, '0');

function random(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

interface Seed {
  songs: LibrarySong[];
  sections: Map<number, SongSection[]>;
  uses: Use[];
}

function seed(): Seed {
  const next = random(669);
  const sections = new Map<number, SongSection[]>();
  const songs = ROWS.map(([title, artist, key, bpm, time, ccli, themes], i): LibrarySong => {
    const id = 1001 + i;
    sections.set(id, title === 'Rest in This' || !artist ? [] : SECTIONS);
    return {
      id,
      title,
      artist,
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
  songs.forEach((song, i) => {
    const never = NEVER_SUNG.includes(song.title);
    const times = never ? 0 : song.bpm ? 6 + Math.floor(next() * 12) : 1 + Math.floor(next() * 6);
    for (let k = 0; k < times; k += 1) {
      const back = Math.floor(next() * 96); // weeks back from today
      const date = new Date(Date.UTC(2026, 11, 27) - back * 7 * 864e5).toISOString().slice(0, 10);
      const campus: RunsheetCampusCode = next() < 0.62 ? 'MNL' : next() < 0.6 ? 'BNE' : 'SEL';
      // The mock then picks a service time and a key: the draws are kept so the same songs come out.
      next();
      if (back < 6) next();
      else next();
      uses.push({ songId: song.id, date, campus });
    }
    // A few songs are already planned.
    if (!never && !song.archived && i % 5 === 0) uses.push({ songId: song.id, date: '2027-01-03', campus: 'MNL' });
    if (!never && !song.archived && i % 9 === 2) uses.push({ songId: song.id, date: '2027-01-10', campus: 'BNE' });
  });
  return { songs, sections, uses };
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

/** `count` songs: the mock's, over and over, each title its own. */
export function manySongs(count: number): LibrarySong[] {
  return Array.from({ length: count }, (_, i) => {
    const song = SEED.songs[i % SEED.songs.length];
    const round = Math.floor(i / SEED.songs.length);
    return { ...song, id: 5000 + i, title: round ? `${song.title} ${round + 1}` : song.title, archived: false };
  });
}

/** The numbers of `manySongs`: each copy was sung as often as the song it is a copy of. */
export function manyUsage(count: number): Record<number, SongUsageSummary> {
  const usage = fixtureUsage();
  return Object.fromEntries(
    Array.from({ length: count }, (_, i) => [5000 + i, usage[SEED.songs[i % SEED.songs.length].id]] as const).filter(([, summary]) => summary),
  );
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
