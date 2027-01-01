import { describe, expect, it, jest } from '@jest/globals';
import { MAJOR_KEYS, MINOR_KEYS } from '@/lib/v3/songs/serviceKey';

/* The edit model is loaded inside the tests, so that without it they fail one by one. */
interface EditableSong {
  title: string;
  sections: Array<{ title: string; content: string }>;
  sheets: Array<{ label: string; url: string }>;
  [detail: string]: unknown;
}
type SongChanges = Record<string, unknown>;

const model = () => jest.requireActual<Record<string, (...args: any[]) => any>>('./index');
const applySongEdit = (...args: unknown[]): string => model().applySongEdit(...args);
const asSongChanges = (value: unknown) => model().asSongChanges(value);
const checkSong = (next: SongChanges, base?: SongChanges) => model().checkSong(next, base);
const editableSong = (item: object): EditableSong => model().editableSong(item);
const emptySong = (): EditableSong => model().emptySong();
const normalizeSong = (song: SongChanges) => model().normalizeSong(song);

const LINK = 'Start the link with https://';
const song = (over: SongChanges = {}): EditableSong => ({ ...emptySong(), title: 'Harbor Light', ...over });

describe('checkSong', () => {
  it('passes a song with only a title', () => {
    expect(checkSong(song())).toEqual({});
  });

  it.each([
    [{ title: '  ' }, { title: 'Give the song a title.' }],
    [{ title: 'Two\nlines' }, { title: 'Keep this on one line.' }],
    [{ artist: 'One\r\nTwo' }, { artist: 'Keep this on one line.' }],
    [{ time: '4/4\u{2028}x' }, { time: 'Keep this on one line.' }],
    [{ themes: ['Joy\nHope'] }, { themes: 'Keep this on one line.' }],
    [{ bpm: '29' }, { bpm: 'A number from 30 to 300.' }],
    [{ bpm: '301' }, { bpm: 'A number from 30 to 300.' }],
    [{ bpm: '4/4' }, { bpm: 'A number from 30 to 300.' }],
    [{ bpm: '1e2' }, { bpm: 'A number from 30 to 300.' }],
    [{ ccli: '12 34' }, { ccli: 'Digits only.' }],
    [{ ccli: 'CCLI 1' }, { ccli: 'Digits only.' }],
    [{ key: 'H' }, { key: 'Pick a key from the list.' }],
    [{ key: 'G-A' }, { key: 'Pick a key from the list.' }],
    [{ youtubeUrl: 'http://youtu.be/madeUpVid01' }, { youtubeUrl: LINK }],
    [{ youtubeUrl: 'youtu.be/madeUpVid01' }, { youtubeUrl: LINK }],
    [{ youtubeUrl: 'https://www.youtube.com/@somechannel' }, { youtubeUrl: 'Use the link of one YouTube video.' }],
    [{ youtubeUrl: 'https://youtu.be/madeUpVid01 and more' }, { youtubeUrl: 'Use the link of one YouTube video.' }],
    [{ sheets: [{ label: 'Chart', url: 'http://files.example/a.pdf' }] }, { sheets: LINK }],
    [{ sheets: [{ label: 'Chart', url: 'javascript:alert(1)' }] }, { sheets: LINK }],
    [{ sheets: [{ label: '', url: 'https://files.example/a.pdf' }] }, { sheets: 'Give every file a name.' }],
    [{ sheets: [{ label: 'Chart [A]', url: 'https://files.example/a.pdf' }] }, { sheets: 'A file name cannot hold [ or ].' }],
    [{ sheets: [{ label: 'Chart', url: 'https://files.example/a b.pdf' }] }, { sheets: 'This link cannot be saved. Copy the link again.' }],
    [{ sheets: [{ label: 'Chart', url: 'https://files.example/a).pdf' }] }, { sheets: 'This link cannot be saved. Copy the link again.' }],
  ] as Array<[SongChanges, SongChanges]>)('refuses %j', (over, errors) => {
    expect(checkSong(song(over))).toEqual(errors);
  });

  it.each([
    { bpm: '30' },
    { bpm: '300' },
    { bpm: '77.5' },
    { ccli: '0012' },
    ...[...MAJOR_KEYS, ...MINOR_KEYS].map((key) => ({ key })),
    { youtubeUrl: 'https://www.youtube.com/watch?list=a&v=madeUpVid01' },
    { sheets: [{ label: 'Chord Chart (A)', url: 'https://files.example/a_(2).pdf' }] },
  ] as SongChanges[])('passes %j', (over) => {
    expect(checkSong(song(over))).toEqual({});
  });

  it.each(['## Chorus', '  ##tag', '---', '--- end', '**Key:** G', '**Note:** softly'])(
    'refuses the lyric line %j, which would not read back as words',
    (line) => {
      const sections = [{ title: 'Verse 1', content: `first\n${line}\nlast` }];
      expect(checkSong(song({ sections }))).toEqual({
        sections: 'A line of lyrics cannot start with "##", "---" or "**Name:**". Change that line.',
      });
    },
  );

  it.each(['a ## b', '**loud**', 'wait --- then', '[Chorus] x2'])('saves the lyric line %j as the same lyrics', (line) => {
    const sections = [{ title: 'Verse 1', content: `first\n${line}\nlast` }];
    expect(checkSong(song({ sections }))).toEqual({});
    const content = applySongEdit('', emptySong(), { sections });
    expect(editableSong({ Title: 'x', Content: content }).sections).toEqual(sections);
  });

  it.each([
    ['a second section with no name', [{ title: 'Verse', content: 'a' }, { title: '', content: 'b' }], 'Give every section after the first a name.'],
    ['a name over two lines', [{ title: 'Verse\n1', content: 'a' }], 'Keep each section name on one line.'],
    ['the name of the files', [{ title: 'Chord chart', content: 'a' }], '“Chord chart” is the name of the files or the video. Pick another section name.'],
    ['the name of the video', [{ title: 'YouTube', content: 'a' }], '“YouTube” is the name of the files or the video. Pick another section name.'],
    ['only a link and no name', [{ title: '', content: 'https://files.example/x' }], 'Give this section a name or some words.'],
  ] as Array<[string, EditableSong['sections'], string]>)('refuses %s', (_name, sections, error) => {
    expect(checkSong(song({ sections }))).toEqual({ sections: error });
  });

  it('does not block another change for a stored value that breaks a check', () => {
    const stored = song({
      bpm: '4/4',
      ccli: 'none',
      key: 'H',
      youtubeUrl: 'http://youtu.be/madeUpVid01',
      sheets: [{ label: 'Old', url: 'http://files.example/old' }],
      sections: [{ title: 'Verse 1', content: '### softly\nla' }],
    });
    expect(checkSong({ ...stored, artist: 'New Name' }, stored)).toEqual({});
    const sections = [...stored.sections, { title: 'Outro', content: 'home' }];
    const sheets = [...stored.sheets, { label: 'New', url: 'https://files.example/new' }];
    expect(checkSong({ sections, sheets }, stored)).toEqual({});
    // Changing the bad value itself is checked again.
    expect(checkSong({ bpm: '6/8', sections: [{ title: 'Verse 1', content: '### loudly' }] }, stored)).toMatchObject({
      bpm: 'A number from 30 to 300.',
      sections: expect.stringContaining('cannot start with'),
    });
  });

  it('refuses a chart link typed as a lyric line, which would be read as a file', () => {
    const sections = [{ title: 'Verse 1', content: 'la\n- [Chord chart](https://files.example/a)' }];
    expect(checkSong(song({ sections }))).toEqual({ sections: 'Put chart links with the files, not in the lyrics.' });
  });

  it('checks a stored file again when only its name changes', () => {
    const stored = song({ sheets: [{ label: 'Chart', url: 'https://files.example/a' }] });
    expect(checkSong({ sheets: [{ label: 'Chart [A]', url: 'https://files.example/a' }] }, stored)).toEqual({
      sheets: 'A file name cannot hold [ or ].',
    });
  });

  it('checks every theme', () => {
    expect(checkSong(song({ themes: ['Joy', 'Hope\n## X'] }))).toEqual({ themes: 'Keep this on one line.' });
  });

  it('drops a repeated file address and an empty section before they are written', () => {
    const file = { label: 'Chart', url: 'https://files.example/a' };
    expect(
      normalizeSong({ sheets: [file, { ...file, label: 'Again' }], sections: [{ title: 'V', content: 'a' }, { title: ' ', content: '\n' }] }),
    ).toEqual({ sheets: [file], sections: [{ title: 'V', content: 'a' }] });
  });

  it('refuses a new section put before lyrics that have no heading', () => {
    const stored = song({ sections: [{ title: '', content: 'words' }] });
    expect(checkSong({ sections: [{ title: 'Intro', content: 'x' }, ...stored.sections] }, stored)).toEqual({
      sections: 'Give every section after the first a name.',
    });
  });
});

describe('asSongChanges', () => {
  it('takes details of the right shape', () => {
    const changes = { title: 'a', themes: ['b'], sections: [{ title: '', content: 'c' }], sheets: [{ label: 'd', url: 'e' }] };
    expect(asSongChanges(changes)).toEqual(changes);
  });

  it.each([null, 'x', [], { tempo: '90' }, { bpm: 90 }, { themes: 'a' }, { sections: [{ title: 'a' }] }, { sheets: [null] }])(
    'refuses %j',
    (value) => {
      expect(asSongChanges(value)).toBeNull();
    },
  );
});
