import { describe, expect, it } from '@jest/globals';
import {
  doubleIds,
  lyricWords,
  parseLibrary,
  searchText,
  songsFor,
  tempoOf,
  titleNorm,
  toLibrarySong,
  toSongPage,
  type RockSongItem,
} from './library';

const FULL = `**Artist:** Harbor Street
**Key:** G
**BPM:** 72
**Time:** 4/4
**CCLI:** 7104412
**Themes:** Trust, Devotion
---
## Verse 1
First light over
the harbour wall
## Chorus
You are near
## Sheet Music
[Chord chart](https://files.example/chart.pdf)
## Video
https://www.youtube.com/watch?v=abc123`;

const item = (over: Partial<RockSongItem> = {}): RockSongItem => ({
  Id: 1,
  Title: 'All My Days',
  Content: FULL,
  Status: 2,
  CreatedDateTime: '2025-03-04T10:00:00',
  ModifiedDateTime: '2026-12-01T09:30:00',
  ...over,
});

describe('toSongPage', () => {
  it('reads every detail of a full song', () => {
    expect(toSongPage(item())).toMatchObject({
      id: 1,
      title: 'All My Days',
      artist: 'Harbor Street',
      key: 'G',
      bpm: '72',
      time: '4/4',
      ccli: '7104412',
      themes: ['Trust', 'Devotion'],
      added: '2025-03-04',
      changed: '2026-12-01',
      archived: false,
      missing: [],
      sheets: [{ label: 'Chord chart', url: 'https://files.example/chart.pdf' }],
      youtubeUrl: 'https://www.youtube.com/watch?v=abc123',
    });
  });

  it('reads the performer beside the songwriters, and lacks nothing without one', () => {
    const song = toSongPage(item({ Content: '**Artist:** Ana Cruz, Ben Ode\n**Performer:** Tidewater Worship\n**Key:** G\n' }));
    expect(song).toMatchObject({ artist: 'Ana Cruz, Ben Ode', performer: 'Tidewater Worship', key: 'G' });
    expect(searchText(song)).toContain('tidewater worship');
    expect(toSongPage(item()).performer).toBeUndefined();
    expect(toSongPage(item()).missing).toEqual([]);
  });

  it('keeps only sections with words, not a video or chart link on its own', () => {
    expect(toSongPage(item()).sections.map((section) => section.title)).toEqual(['Verse 1', 'Chorus']);
  });

  it.each([
    ['**Artist:** Harbor Street\n', 'artist'],
    ['**Key:** G\n', 'original key'],
    ['**BPM:** 72\n', 'BPM'],
    ['**Time:** 4/4\n', 'time'],
    ['**CCLI:** 7104412\n', 'CCLI'],
    ['**Themes:** Trust, Devotion\n', 'themes'],
  ])('names the one detail missing without %j', (line, detail) => {
    expect(toSongPage(item({ Content: FULL.replace(line, '') })).missing).toEqual([detail]);
  });

  it.each([
    '- [Chord chart](https://files.example/c.pdf)',
    '[Chord chart](https://files.example/Joy%20(G).pdf)',
  ])('does not count %s as lyrics', (link) => {
    const song = toSongPage(item({ Content: `**Artist:** X\n---\n${link}` }));
    expect(song.sections).toEqual([]);
    expect(song.missing).toContain('lyrics');
  });

  it('names every detail an empty song lacks', () => {
    const song = toSongPage(item({ Content: '**Artist:**\n---\n[Chord chart](https://files.example/c.pdf)' }));
    expect(song.missing).toEqual(['artist', 'original key', 'BPM', 'time', 'CCLI', 'themes', 'lyrics']);
    expect(song.sections).toEqual([]);
    expect(song.themes).toEqual([]);
  });

  it('shows a key and a CCLI number as they were typed', () => {
    const song = toSongPage(item({ Content: '**Key:** G major / Em\n**CCLI:** n/a (public domain)' }));
    expect(song.key).toBe('G major / Em');
    expect(song.ccli).toBe('n/a (public domain)');
    expect(song.missing).not.toContain('original key');
    expect(song.missing).not.toContain('CCLI');
  });

  it.each([1, 3, undefined])('is archived when the Rock status is %s', (Status) => {
    expect(toSongPage(item({ Status })).archived).toBe(true);
  });

  it('keeps the whole title, brackets and all', () => {
    expect(toSongPage(item({ Title: ' Morning By Morning (Live) ' })).title).toBe('Morning By Morning (Live)');
  });
});

describe('tempoOf', () => {
  it.each([
    ['79', 'slow'],
    ['80', 'mid'],
    ['120', 'mid'],
    ['121', 'fast'],
    [undefined, 'none'],
    ['', 'none'],
    ['about 72', 'none'],
  ])('puts a BPM of %s in %s', (bpm, band) => {
    expect(tempoOf(bpm)).toBe(band);
  });
});

describe('doubles', () => {
  const song = (id: number, title: string, archived = false) => ({ id, title, archived });

  it('ignores brackets, case and punctuation', () => {
    expect(titleNorm('Morning By Morning (Live)')).toBe(titleNorm('morning, by  morning!'));
    expect([...doubleIds([song(1, 'Unfailing'), song(2, 'UNFAILING (Acoustic)'), song(3, 'Hold Fast')])]).toEqual([1, 2]);
  });

  it('does not count an archived song', () => {
    expect(doubleIds([song(1, 'Unfailing'), song(2, 'Unfailing', true)]).size).toBe(0);
  });

  it('tells titles in other scripts and titles with numbers apart, and never groups titles with no letters', () => {
    expect(doubleIds([song(1, '은혜'), song(2, '사랑'), song(3, '!!!'), song(4, '???')]).size).toBe(0);
    expect(doubleIds([song(1, 'Psalm 23'), song(2, 'Psalm 91'), song(3, 'की'), song(4, 'कू')]).size).toBe(0);
    expect([...doubleIds([song(1, '은혜'), song(2, '은혜 (Live)')])]).toEqual([1, 2]);
  });
});

describe('songsFor', () => {
  const items = [
    item({ Id: 1 }),
    item({ Id: 2, Content: '' }),
    item({ Id: 3, Title: 'Come and See', Status: 1 }),
  ];

  it('gives an editor every song, what each lacks and the double marks', () => {
    const songs = songsFor(items, true);
    expect(songs.map((song) => [song.id, song.archived, song.double])).toEqual([
      [1, false, true],
      [2, false, true],
      [3, true, undefined],
    ]);
    expect(songs[1].missing).toContain('lyrics');
  });

  it('gives a reader no archived song, no missing details and no double mark', () => {
    const songs = songsFor(items, false);
    expect(songs.map((song) => song.id)).toEqual([1, 2]);
    for (const song of songs) {
      expect(song).not.toHaveProperty('missing');
      expect(song).not.toHaveProperty('double');
    }
  });

  it('leaves lyrics and links out of a library row', () => {
    const row = toLibrarySong(toSongPage(item()));
    for (const field of ['sections', 'sheets', 'youtubeUrl', 'changed']) expect(row).not.toHaveProperty(field);
  });
});

describe('Find', () => {
  it('searches title, artist, CCLI, themes and the lyrics across line ends', () => {
    const song = toSongPage(item());
    const text = searchText(song, lyricWords(song.sections));
    for (const query of ['all my', 'harbor', '7104412', 'devotion', 'light over the harbour', 'you are near']) {
      expect(text).toContain(query);
    }
    expect(searchText(song)).not.toContain('harbour wall');
  });
});

describe('parseLibrary', () => {
  const items = [item(), item({ Id: 2, Title: 'All My Days (Live)', Status: 1, Content: '' })];
  const parsed = parseLibrary(items);

  it('gives every song its row, with what it lacks and no lyrics or marks', () => {
    expect(parsed.songs).toEqual(songsFor(items, true).map(({ double: _double, ...song }) => toLibrarySong(song)));
    expect(parsed.songs[1]).toMatchObject({ archived: true });
    expect(parsed.songs[1].missing).toContain('lyrics');
    expect(JSON.stringify(parsed.songs)).not.toContain('harbour wall');
  });

  it('gives the words of the lyrics by song, and no entry for a song without', () => {
    expect(parsed.words).toEqual({ 1: lyricWords(toSongPage(item()).sections) });
  });
});
