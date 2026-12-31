/** Issue 669 design mock: made-up songs, people and services. Nothing here is real data. */
export type Campus = 'MNL' | 'BNE' | 'SEL';
export interface Section { title: string; content: string }
export interface Sheet { label: string; url: string }
export interface Song {
  id: number; title: string; artist?: string; key?: string; bpm?: string; time?: string; ccli?: string;
  themes: string[]; youtube?: string; sheets: Sheet[]; sections: Section[];
  added: string; changed?: { at: string; by: string };
  archived?: { at: string; by: string };
  /** Set while this song is folded into another by a combine. */
  into?: number;
  /** On the song kept: what the last combine did, for Undo. */
  combined?: { at: string; by: string; ids: number[]; before: Partial<Song>; moved: number };
}
export interface Use { id: number; songId: number; from?: number; date: string; campus: Campus; time: string; name: string; venue: string; key?: string }
export interface Service { id: number; date: string; campus: Campus; time: string; name: string; venue: string; rows: Array<{ id: number; at: string; title: string; song?: string }> }

export const NOW = '2026-12-31';
export const CAMPUS_NAME: Record<Campus, string> = { MNL: 'Manila', BNE: 'Brisbane', SEL: 'Seoul' };
export const MAJOR = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const MINOR = ['Cm', 'C#m', 'Dm', 'D#m', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Abm', 'Am', 'Bbm', 'Bm'];
export const TIMES = ['4/4', '3/4', '6/8', '12/8', '2/4'];
export const SECTION_NAMES = ['Verse 1', 'Verse 2', 'Verse 3', 'Pre-chorus', 'Chorus', 'Bridge', 'Tag', 'Intro', 'Outro'];
export const PEOPLE = { admin: 'Mara Santos', editor: 'Jo Reyes', reader: 'Bea Villanueva', other: 'Paolo Lim' };

const L = (a: string, b: string): Section[] => [
  { title: 'Verse 1', content: a },
  { title: 'Chorus', content: b },
  { title: 'Verse 2', content: 'Made-up second verse line one\nMade-up second verse line two\nA third line for the mock\nAnd a last one to close' },
  { title: 'Bridge', content: 'Made-up bridge, sung twice\nMade-up bridge, sung twice' },
];
const V = 'First light over the harbour wall\nI lift my eyes, I hear the call\nEvery shadow has to move\nWhen the morning speaks of you';
const C = 'You are near, you are near\nIn the quiet, in the fear\nAll my days are held right here\nYou are near';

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

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const pad = (n: number) => String(n).padStart(2, '0');
const VENUE: Record<Campus, string> = { MNL: 'Main Auditorium', BNE: 'Riverside Hall', SEL: 'Hangang Room' };
const SUNG_TIMES: Record<Campus, string[]> = { MNL: ['9AM', '11AM', '4PM'], BNE: ['10AM'], SEL: ['11AM', '2PM'] };

export function seed(): { songs: Song[]; uses: Use[]; services: Service[] } {
  const r = rng(669);
  const songs: Song[] = ROWS.map(([title, artist, key, bpm, time, ccli, themes], i) => ({
    id: 1001 + i, title, artist, key, bpm, time, ccli,
    themes: themes ? themes.split(', ') : [],
    youtube: bpm ? 'https://youtube.example/watch?v=mock' + i : undefined,
    sheets: key && i % 3 !== 1 ? [{ label: 'Chord chart', url: 'https://files.example/chart-' + i + '.pdf' }, ...(i % 4 === 0 ? [{ label: 'Vocal parts', url: 'https://files.example/vocals-' + i + '.pdf' }] : [])] : [],
    sections: title === 'Rest in This' || !artist ? [] : L(V, C),
    added: '202' + (4 + (i % 3)) + '-' + pad(1 + (i * 5) % 12) + '-' + pad(1 + (i * 7) % 27),
    changed: i % 4 === 0 ? { at: '2026-12-0' + (1 + (i % 8)), by: i % 8 === 0 ? PEOPLE.editor : PEOPLE.other } : undefined,
  }));
  // Three songs already archived, as in the real library.
  for (const t of ['Come and See', 'The Long Way Home', 'Light of the City']) {
    const s = songs.find((x) => x.title === t)!; s.archived = { at: '2026-10-04', by: PEOPLE.admin };
  }
  const uses: Use[] = [];
  let uid = 1;
  const KEYS_UP: Record<string, string[]> = { G: ['G', 'A', 'G', 'F'], A: ['A', 'G', 'A', 'Bb-B'], D: ['D', 'E', 'D', 'C'], E: ['E', 'D', 'E'], C: ['C', 'D', 'C'], F: ['F', 'G'], B: ['B', 'A', 'Bb-B-C'], Bb: ['Bb', 'A'], Eb: ['Eb', 'D'] };
  songs.forEach((s, i) => {
    const never = ['Rest in This', 'Only You Remain', 'Morning By Morning (Live)'].includes(s.title);
    const n = never ? 0 : s.bpm ? 6 + Math.floor(r() * 12) : 1 + Math.floor(r() * 6);
    for (let k = 0; k < n; k += 1) {
      const back = Math.floor(r() * 96);            // weeks back from today
      const d = new Date(Date.UTC(2026, 11, 27) - back * 7 * 864e5);
      const campus: Campus = r() < 0.62 ? 'MNL' : r() < 0.6 ? 'BNE' : 'SEL';
      const times = SUNG_TIMES[campus];
      const date = d.toISOString().slice(0, 10);
      // Keys per service exist from the start of 251. Older ones are known from the title, or not at all.
      const pool = (s.key && KEYS_UP[s.key]) || (s.key ? [s.key] : []);
      // 'orig' stands for a service that has no key of its own.
      const key = back < 6 ? pool[Math.floor(r() * pool.length)] : r() < 0.45 ? pool[0] : undefined;
      uses.push({ id: uid++, songId: s.id, date, campus, time: times[Math.floor(r() * times.length)], name: 'Sunday Service', venue: VENUE[campus], key });
    }
    // A few songs are already planned.
    if (!never && !s.archived && i % 5 === 0) uses.push({ id: uid++, songId: s.id, date: '2027-01-03', campus: 'MNL', time: i % 2 ? '11AM' : '9AM', name: 'Sunday Service', venue: VENUE.MNL, key: i % 2 ? 'orig' : s.key });
    if (!never && !s.archived && i % 9 === 2) uses.push({ id: uid++, songId: s.id, date: '2027-01-10', campus: 'BNE', time: '10AM', name: 'Sunday Service', venue: VENUE.BNE, key: 'orig' });
  });
  const svc = (id: number, date: string, campus: Campus, time: string, name: string, songsIn: Array<string | undefined>): Service => {
    const base = time === '9AM' ? 9 : time === '11AM' ? 11 : time === '10AM' ? 10 : time === '7PM' ? 19 : 16;
    const t = (m: number) => { const h = base + Math.floor(m / 60); const mm = m % 60; return (h > 12 ? h - 12 : h) + (mm ? ':' + pad(mm) : '') + (h >= 12 ? 'PM' : 'AM'); };
    const titles = ['Countdown', 'Song 1', 'Song 2', 'Welcome', 'Song 3', 'Message', 'Response song', 'Closing'];
    const mins = [0, 5, 10, 15, 20, 26, 66, 72];
    let k = 0;
    return { id, date, campus, time, name, venue: VENUE[campus], rows: titles.map((title, i) => ({ id: id * 10 + i, at: t(mins[i]), title, song: /song/i.test(title) ? songsIn[k++] : undefined })) };
  };
  const services: Service[] = [
    svc(501, '2027-01-03', 'MNL', '9AM', 'Sunday Service', ['Open the Gates', 'All My Days', undefined, undefined]),
    svc(502, '2027-01-03', 'MNL', '11AM', 'Sunday Service', ['Open the Gates', undefined, undefined, undefined]),
    svc(503, '2027-01-03', 'MNL', '4PM', 'Sunday Service', [undefined, undefined, undefined, undefined]),
    svc(504, '2027-01-08', 'MNL', '7PM', 'Favor Youth Night', ['Sing It Out', undefined, undefined, undefined]),
    svc(505, '2027-01-10', 'MNL', '9AM', 'Sunday Service', [undefined, undefined, undefined, undefined]),
    svc(506, '2027-01-10', 'BNE', '10AM', 'Sunday Service', ['Bright Morning', undefined, undefined, undefined]),
    svc(507, '2027-01-10', 'SEL', '11AM', 'Sunday Service', [undefined, undefined, undefined, undefined]),
  ];
  return { songs, uses, services };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "20 Dec" this year, "20 Dec 2025" otherwise. */
export function shortDate(iso: string, year = false): string {
  const [y, m, d] = iso.split('-').map(Number);
  return d + ' ' + MON[m - 1] + (year || String(y) !== NOW.slice(0, 4) ? ' ' + y : '');
}
export const weekday = (iso: string) => DAY[new Date(iso + 'T00:00:00Z').getUTCDay()];
export const norm = (t: string) => t.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const tempoOf = (bpm?: string) => (!bpm ? 'none' : Number(bpm) < 80 ? 'slow' : Number(bpm) <= 120 ? 'mid' : 'fast');
export const TEMPO_LABEL: Record<string, string> = { slow: 'Slow', mid: 'Mid', fast: 'Fast', none: 'No BPM' };
/** What a complete song has. Lyrics count as one. */
export const GAPS: Array<[string, (s: Song) => boolean]> = [
  ['artist', (s) => !s.artist], ['original key', (s) => !s.key], ['BPM', (s) => !s.bpm], ['time', (s) => !s.time],
  ['CCLI', (s) => !s.ccli], ['themes', (s) => s.themes.length === 0], ['lyrics', (s) => s.sections.length === 0],
];
export const gapsOf = (s: Song) => GAPS.filter(([, miss]) => miss(s)).map(([name]) => name);
