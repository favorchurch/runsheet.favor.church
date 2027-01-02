import { artistNames, artistRow, artistsOf, byArtist, NO_ARTIST } from './artists';

const song = (artist?: string, archived = false) => ({ artist, archived });
const counts = (songs: Array<ReturnType<typeof song>>) => artistsOf(songs).map(({ name, songs: theirs }) => ({ name, songs: theirs.length }));

describe('artistNames', () => {
  it('splits a line at commas, semicolons and bars, and gives each name once', () => {
    expect(artistNames('Ana Cruz, Ben Ode|Carl Uy ,, ana cruz; Dee Fox')).toEqual(['Ana Cruz', 'Ben Ode', 'Carl Uy', 'Dee Fox']);
    expect(artistNames('for King & Country')).toEqual(['for King & Country']);
    expect(artistNames(' , ')).toEqual([]);
    expect(artistNames(undefined)).toEqual([]);
  });
});

describe('artistsOf', () => {
  it('counts a song for each of its names, A to Z, with the songs of no artist last', () => {
    expect(counts([song('Zed Ray, Ana Cruz'), song('Ana Cruz'), song(), song('Émile Roy'), song('Gone Now', true)])).toEqual([
      { name: 'Ana Cruz', songs: 2 },
      { name: 'Émile Roy', songs: 1 },
      { name: 'Zed Ray', songs: 1 },
      { name: null, songs: 1 },
    ]);
  });

  it('joins spellings that differ in case, accents or punctuation, under the one most songs use, and no others', () => {
    const songs = [song('Joe L Barnes'), song('Joe L. Barnes'), song('joe l. barnes'), song('Joe L. Barnes'), song('Joe Barnes')];
    expect(counts(songs)).toEqual([{ name: 'Joe Barnes', songs: 1 }, { name: 'Joe L. Barnes', songs: 4 }]);
    expect(songs.filter(byArtist('JOE L BARNES'))).toHaveLength(4);
  });
});

it('finds the songs of an artist by the whole name, and those with none', () => {
  const songs = [song('Ana Cruz, Ben Ode'), song('Ana Cruzado'), song(''), song(), song('none')];
  expect(songs.filter(byArtist('Ana Cruz'))).toEqual([songs[0]]);
  expect(songs.filter(byArtist(NO_ARTIST))).toEqual([songs[2], songs[3]]);
});

describe('artistRow', () => {
  const titled = (id: number, title: string, themes: string[] = []) => ({ id, title, themes });
  const sung = (date: string) => ({ sung: 1, coming: 0, last: { date, campus: 'MNL' as const } });
  const songs = [titled(1, 'Cedar'), titled(2, 'Amber', ['Joy']), titled(3, 'Birch (CCLI 7157692)', ['Hope', 'Joy']), titled(4, 'Dune')];

  it('gives three titles, the last sung first and the never sung after by title, without the CCLI number', () => {
    expect(artistRow({ name: 'Ana Cruz', songs }, { 3: sung('2026-12-20'), 4: sung('2026-11-01'), 1: { sung: 0, coming: 2 } })).toEqual({
      name: 'Ana Cruz',
      songs: 4,
      recent: ['Birch', 'Dune', 'Amber'],
      theme: 'Hope',
      last: { date: '2026-12-20', campus: 'MNL' },
    });
  });

  it('goes by title alone without numbers, and names a title once', () => {
    expect(artistRow({ name: null, songs: [titled(1, 'Birch (CCLI 1)'), titled(2, 'Birch'), titled(3, 'Cedar')] })).toEqual({ name: null, songs: 3, recent: ['Birch', 'Cedar'] });
  });
});
