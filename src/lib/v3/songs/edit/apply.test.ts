import { describe, expect, it, jest } from '@jest/globals';
import { parseRockSongContent } from '@/lib/songParser';
import { themeList } from '@/lib/v3/songs/library';

/* The edit model is loaded inside the tests, so that without it they fail one by one. */
interface EditableSong {
  title: string;
  artist: string;
  performer: string;
  key: string;
  bpm: string;
  time: string;
  ccli: string;
  themes: string[];
  sections: Array<{ title: string; content: string }>;
  youtubeUrl: string;
  sheets: Array<{ label: string; url: string }>;
}
type SongDetail = keyof EditableSong;
type SongChanges = Partial<EditableSong>;

const model = () => jest.requireActual<Record<string, (...args: any[]) => any>>('./index');
const applySongEdit = (content: string, base: SongChanges, next: SongChanges): string => model().applySongEdit(content, base, next);
const editableSong = (item: { Title: string; Content: string }): EditableSong => model().editableSong(item);
const emptySong = (): EditableSong => model().emptySong();

/* Made-up songs in every shape the library holds. */
const FACTS = {
  artist: '**Artist:** Quiet Harbor',
  ccli: '**CCLI:** 1234567',
  key: '**Key:** G',
  themes: '**Themes:** Trust, Rest',
  bpm: '**BPM:** 72',
  time: '**Time Signature:** 4/4',
};
const facts = Object.values(FACTS).join('\n');
const VERSE = 'Paper lanterns over water\nSmall lights along the way';
const CHORUS = 'Carry the morning in\nCarry it in';
const lyrics = `## Verse 1\n${VERSE}\n\n## Chorus\n${CHORUS}\n`;
const VIDEO = 'https://youtu.be/madeUpVid01';
const CHART = { label: 'Chord Chart (A)', url: 'https://files.example/chart-a.pdf' };
const LEAD = { label: 'Lead Sheet', url: 'https://files.example/lead' };
const files = `- [${CHART.label}](${CHART.url})\n- [${LEAD.label}](${LEAD.url})\n`;
const video = `## YouTube\n${VIDEO}\n`;
const sheets = `## Sheet Music\n${files}`;

const USUAL = `${facts}\n---\n${lyrics}\n---\n${video}\n${sheets}`;

const SHAPES: Record<string, string> = {
  'the usual layout': USUAL,
  'no trailing line end': USUAL.trimEnd(),
  'Windows line ends': USUAL.replace(/\n/g, '\r\n'),
  'no divider at all': `${facts}\n${lyrics}\n${video}\n${sheets}`,
  'one divider, after the facts': `${facts}\n---\n${lyrics}\n${video}\n${sheets}`,
  'one divider, before the video': `${facts}\n${lyrics}\n---\n${video}\n${sheets}`,
  'three dividers': `${facts}\n---\n${lyrics}\n---\n${video}\n---\n${sheets}`,
  'lyrics with no heading': `${facts}\n---\n${VERSE}\n\n---\n${video}\n${sheets}`,
  'lyrics with no heading and no divider': `${facts}\n\n${VERSE}\n\n${video}\n${sheets}`,
  'a free line between the facts': USUAL.replace(FACTS.ccli, `${FACTS.ccli}\n(based on the recording by Quiet Harbor)`),
  'headings in capitals': USUAL.replace('## Verse 1', '## VERSE 1')
    .replace('## Chorus', '## CHORUS')
    .replace('## YouTube', '## YOUTUBE')
    .replace('## Sheet Music', '## SHEET MUSIC'),
  'a BPM with a point': USUAL.replace(FACTS.bpm, '**BPM:** 77.5'),
  'a BPM that is a time': USUAL.replace(FACTS.bpm, '**BPM:** 4/4'),
  'a time that is a number': USUAL.replace(FACTS.time, '**Time Signature:** 144'),
  'other labels': USUAL.replace('**Key:**', '**Original Key:**').replace('**BPM:**', '**Tempo:**').replace('**Time Signature:**', '**Time:**'),
};

/** Lines with their endings. */
const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** The lines one text has and the other has not, in order: everything else is byte for byte the same. */
function lineDiff(before: string, after: string): { removed: string[]; added: string[] } {
  const a = linesOf(before);
  const b = linesOf(after);
  const bare = (line: string) => line.replace(/\r?\n$/, '');
  // A last line that gains its ending because something now follows, or loses it, is the same line.
  const same = (x: string, y: string) => x === y || ((!x.endsWith('\n') || !y.endsWith('\n')) && bare(x) === bare(y));
  const length = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      length[i][j] = same(a[i], b[j]) ? length[i + 1][j + 1] + 1 : Math.max(length[i + 1][j], length[i][j + 1]);
    }
  }
  const removed: string[] = [];
  const added: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && same(a[i], b[j])) {
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && length[i + 1][j] >= length[i][j + 1])) removed.push(bare(a[i++]));
    else added.push(bare(b[j++]));
  }
  return { removed, added };
}

const read = (content: string) => editableSong({ Title: 'Harbor Light', Content: content });

/** The song as the song page reads it. */
function parsed(content: string) {
  const song = parseRockSongContent({ Id: 1, Title: 'Harbor Light', Content: content });
  return {
    artist: song.artist ?? '',
    performer: song.performer ?? '',
    key: song.key ?? '',
    bpm: song.bpm ?? '',
    time: song.timeSignature ?? '',
    ccli: song.ccli ?? '',
    themes: themeList(song.themes),
    youtubeUrl: song.youtubeUrl ?? '',
    sheets: song.sheetMusicLinks,
  };
}
type Parsed = ReturnType<typeof parsed>;

/** Saves one detail over what the content holds. */
function change<K extends SongDetail>(content: string, detail: K, value: EditableSong[K]): string {
  return applySongEdit(content, { [detail]: read(content)[detail] }, { [detail]: value });
}

const NEW: Omit<Parsed, 'sheets' | 'performer'> = {
  artist: 'Stone Valley Band',
  key: 'Bb',
  bpm: '96',
  time: '6/8',
  ccli: '7654321',
  themes: ['Joy', 'Hope'],
  youtubeUrl: 'https://youtu.be/madeUpVid02',
};
const FACT_DETAILS = ['artist', 'key', 'bpm', 'time', 'ccli', 'themes'] as const;
/** The line of one detail in a shape, whatever label it is stored under. */
const factLine = (content: string, detail: (typeof FACT_DETAILS)[number]) => {
  const labels = { artist: 'Artist', key: '(?:Original )?Key', bpm: '(?:BPM|Tempo)', time: 'Time(?: Signature)?', ccli: 'CCLI', themes: 'Themes' };
  return new RegExp(`^\\*\\*${labels[detail]}:\\*\\*.*$`, 'm').exec(content.replace(/\r/g, ''))![0];
};
/** What the song page reads for the lyrics: every section but the video's and the free line's. */
const pageLyrics = (content: string) =>
  parseRockSongContent({ Id: 1, Title: 'x', Content: content })
    .sections.filter((section) => !/^(youtube|lyrics)$/i.test(section.title))
    .map(({ title, content: words }) => ({ title, content: words.replace(/\r/g, '') }));

describe.each(Object.entries(SHAPES))('%s', (_shape, content) => {
  it('is the same string with nothing changed', () => {
    const song = read(content);
    expect(applySongEdit(content, song, song)).toBe(content);
    expect(applySongEdit(content, song, {})).toBe(content);
  });

  it('is read by the form as the song page reads it', () => {
    const { title: _title, sections: _sections, ...details } = read(content);
    expect(details).toEqual(parsed(content));
  });

  it.each(FACT_DETAILS)('changes the %s on its own line only', (detail) => {
    const result = change(content, detail, NEW[detail] as never);
    const line = factLine(content, detail);
    const label = /^\*\*.*?:\*\*/.exec(line)![0];
    expect(lineDiff(content, result)).toEqual({ removed: [line], added: [`${label} ${[NEW[detail]].flat().join(', ')}`] });
    expect(parsed(result)).toEqual({ ...parsed(content), [detail]: NEW[detail] });
  });

  it.each(FACT_DETAILS)('removes the line of a cleared %s', (detail) => {
    const cleared = detail === 'themes' ? [] : '';
    const result = change(content, detail, cleared as never);
    expect(lineDiff(content, result)).toEqual({ removed: [factLine(content, detail)], added: [] });
    expect(parsed(result)).toEqual({ ...parsed(content), [detail]: cleared });
  });

  it.each(FACT_DETAILS)('adds a missing %s among the facts', (detail) => {
    const without = change(content, detail, (detail === 'themes' ? [] : '') as never);
    const result = change(without, detail, NEW[detail] as never);
    const { removed, added } = lineDiff(without, result);
    expect(removed).toEqual([]);
    expect(added).toHaveLength(1);
    expect(parsed(result)).toEqual({ ...parsed(content), [detail]: NEW[detail] });
    // Among the facts: before the first lyric line.
    expect(result.indexOf(added[0])).toBeLessThan(result.indexOf('Paper lanterns'));
  });

  it('changes the video address only', () => {
    const result = change(content, 'youtubeUrl', NEW.youtubeUrl);
    expect(lineDiff(content, result)).toEqual({ removed: [VIDEO], added: [NEW.youtubeUrl] });
    expect(parsed(result)).toEqual({ ...parsed(content), youtubeUrl: NEW.youtubeUrl });
  });

  it('removes a cleared video and nothing of the rest', () => {
    const result = change(content, 'youtubeUrl', '');
    const { removed, added } = lineDiff(content, result);
    expect(added).toEqual([]);
    expect(removed.filter((line) => line.trim())).toEqual([expect.stringMatching(/^## youtube$/i), VIDEO]);
    expect(parsed(result)).toEqual({ ...parsed(content), youtubeUrl: '' });
    expect(read(result).sections).toEqual(read(content).sections);
  });

  it('renames one file on its own line', () => {
    const renamed = { ...CHART, label: 'Chord Chart (Bb)' };
    const result = change(content, 'sheets', [renamed, LEAD]);
    expect(lineDiff(content, result)).toEqual({
      removed: [`- [${CHART.label}](${CHART.url})`],
      added: [`- [${renamed.label}](${renamed.url})`],
    });
    expect(parsed(result)).toEqual({ ...parsed(content), sheets: [renamed, LEAD] });
  });

  it('adds, moves and removes files', () => {
    const vocal = { label: 'Vocal Chart', url: 'https://files.example/vocal.pdf' };
    for (const sheets of [[CHART, LEAD, vocal], [vocal, CHART, LEAD], [CHART, vocal, LEAD], [LEAD, CHART], [LEAD], [vocal], []]) {
      const result = change(content, 'sheets', sheets);
      expect(parsed(result)).toEqual({ ...parsed(content), sheets });
      expect(read(result).sections).toEqual(read(content).sections);
      const moved = lineDiff(content, result);
      for (const line of [...moved.removed, ...moved.added]) expect(line).toMatch(/^(- \[|## sheet music$|$)/i);
    }
  });

  const sections = () => read(content).sections;
  const OUTRO = { title: 'Outro', content: 'Home by the late tide' };

  it('changes the words of one section only', () => {
    const next = sections().with(0, { ...sections()[0], content: 'A new first line\nSmall lights along the way' });
    const result = change(content, 'sections', next);
    expect(lineDiff(content, result)).toEqual({ removed: ['Paper lanterns over water'], added: ['A new first line'] });
    expect(read(result)).toEqual({ ...read(content), sections: next });
  });

  it('adds, moves, renames and removes a section, leaving the rest', () => {
    const song = read(content);
    const now = sections();
    // A section with no heading can only be first, so what moves in front of it needs a name first.
    const named = now.map((section, i) => ({ ...section, title: section.title || `Part ${i + 1}` }));
    const cases = [
      [...now, OUTRO],
      [OUTRO, ...named],
      [named[0], OUTRO, ...named.slice(1)],
      [...named].reverse(),
      named.with(0, { ...named[0], title: 'Bridge' }),
      now.slice(0, -1),
      now.slice(1),
      [],
    ];
    for (const next of cases) {
      const result = change(content, 'sections', next);
      expect(read(result)).toEqual({ ...song, sections: next });
      expect(parsed(result)).toEqual(parsed(content));
      if (next.every((section) => section.title)) expect(pageLyrics(result)).toEqual(next);
      for (const line of lineDiff(content, result).removed) expect(line).not.toMatch(/madeUpVid|files\.example|^\*\*|^\(based/);
    }
  });

  it('keeps the line ends the song uses', () => {
    const next = [...sections(), OUTRO];
    const result = change(content, 'sections', next);
    const ends = new Set(result.match(/\r?\n/g));
    expect([...ends]).toEqual([content.includes('\r\n') ? '\r\n' : '\n']);
    expect(result.endsWith('\n')).toBe(content.endsWith('\n'));
  });
});

/* No song had a performer when the field came (issue 804): each shape above is without it. */
describe.each(Object.entries(SHAPES))('the performer, %s', (_shape, content) => {
  const NAME = 'Tidewater Worship';

  it('is a line of its own under the songwriters, and clearing it gives the same string back', () => {
    const added = change(content, 'performer', NAME);
    expect(lineDiff(content, added)).toEqual({ removed: [], added: [`**Performer:** ${NAME}`] });
    expect(linesOf(added).findIndex((line) => line.startsWith('**Performer:**'))).toBe(1);
    expect(parsed(added)).toEqual({ ...parsed(content), performer: NAME });
    expect(read(added)).toEqual({ ...read(content), performer: NAME });
    expect(change(added, 'performer', '')).toBe(content);
  });

  it('stays on its line while the songwriters change, and is not written for a song without one', () => {
    const added = change(content, 'performer', NAME);
    const changed = change(added, 'artist', NEW.artist);
    expect(lineDiff(added, changed)).toEqual({ removed: [FACTS.artist], added: [`**Artist:** ${NEW.artist}`] });
    expect(parsed(changed)).toMatchObject({ artist: NEW.artist, performer: NAME });
    expect(change(content, 'artist', NEW.artist)).not.toMatch(/performer/i);
  });
});

describe.each([
  ['no songwriters', USUAL.replace(`${FACTS.artist}\n`, '')],
  ['an empty line for the songwriters', USUAL.replace(FACTS.artist, '**Artist:**')],
  ['the songwriters last', USUAL.replace(facts, [...Object.values(FACTS).slice(1), FACTS.artist].join('\n'))],
  ['no facts', `${lyrics}\n---\n${video}`],
])('the performer where there is %s', (_shape, content) => {
  it.each(['Tidewater Worship', "The $& Tide, Ana's **Friends**"])('%s is one new line, and clearing it gives the same string back', (name) => {
    const added = change(content, 'performer', name);
    expect(added).toContain(`**Performer:** ${name}`);
    expect(lineDiff(content, added).removed).toEqual([]);
    expect(read(added)).toEqual({ ...read(content), performer: name });
    expect(change(added, 'performer', '')).toBe(content);
  });
});

describe('the usual layout', () => {
  it('appends a section before the divider of the video', () => {
    expect(change(USUAL, 'sections', [...read(USUAL).sections, { title: 'Outro', content: 'Home' }])).toBe(
      USUAL.replace(CHORUS, `${CHORUS}\n\n## Outro\nHome`),
    );
  });

  it('removes a section with its blank line', () => {
    expect(change(USUAL, 'sections', read(USUAL).sections.slice(0, 1))).toBe(USUAL.replace(`\n## Chorus\n${CHORUS}\n`, ''));
  });

  it('moves a section and leaves the dividers where they are', () => {
    expect(change(USUAL, 'sections', read(USUAL).sections.toReversed())).toBe(
      USUAL.replace(`## Verse 1\n${VERSE}\n\n## Chorus\n${CHORUS}`, `## Chorus\n${CHORUS}\n\n## Verse 1\n${VERSE}`),
    );
  });

  it('renames a section on its heading line only', () => {
    const next = read(USUAL).sections.with(1, { title: 'Refrain', content: CHORUS });
    expect(lineDiff(USUAL, change(USUAL, 'sections', next))).toEqual({ removed: ['## Chorus'], added: ['## Refrain'] });
  });
});

describe('a song with no Content', () => {
  const song: SongChanges = {
    artist: 'Quiet Harbor',
    ccli: '1234567',
    key: 'G',
    themes: ['Trust', 'Rest'],
    bpm: '72',
    time: '4/4',
    sections: [
      { title: 'Verse 1', content: VERSE },
      { title: 'Chorus', content: CHORUS },
    ],
    youtubeUrl: VIDEO,
    sheets: [CHART, LEAD],
  };

  it('is written in the usual layout', () => {
    expect(applySongEdit('', emptySong(), song)).toBe(USUAL.trimEnd());
  });

  it.each(Object.keys(song) as SongDetail[])('takes the %s on its own', (detail) => {
    const result = applySongEdit('', emptySong(), { [detail]: song[detail] });
    expect(read(result)).toEqual({ ...emptySong(), title: 'Harbor Light', [detail]: song[detail] });
  });

  it('stays empty with nothing in it', () => {
    expect(applySongEdit('', emptySong(), emptySong())).toBe('');
  });
});

describe('a song with only part of the layout', () => {
  const ADDED = { title: 'Verse 1', content: VERSE };

  it.each([
    ['facts only', '**Key:** G\n'],
    ['facts and a divider', '**Key:** G\n---\n'],
    ['facts and a video', `**Key:** G\n---\n## YouTube\n${VIDEO}\n`],
    ['facts, two dividers and a video', `**Key:** G\n---\n---\n## YouTube\n${VIDEO}\n`],
    ['a video and no facts', `## YouTube\n${VIDEO}\n`],
    ['files only', `## Sheet Music\n- [${CHART.label}](${CHART.url})\n`],
    ['one line of text', 'no heading, no facts'],
  ])('takes a first or a further section: %s', (_name, content) => {
    const next = [...read(content).sections, ADDED];
    const result = change(content, 'sections', next);
    expect(read(result)).toEqual({ ...read(content), sections: next });
    expect(parsed(result)).toEqual(parsed(content));
    expect(lineDiff(content, result).removed).toEqual([]);
  });

  it.each([
    ['facts and lyrics', `**Key:** G\n---\n## Verse 1\n${VERSE}\n`],
    ['lyrics with no heading and no divider', `**Key:** G\n${VERSE}`],
    ['nothing but facts', '**Key:** G\n'],
  ])('takes a first video and a first file: %s', (_name, content) => {
    const withFile = change(content, 'sheets', [CHART]);
    const result = change(withFile, 'youtubeUrl', VIDEO);
    expect(read(result)).toEqual({ ...read(content), sheets: [CHART], youtubeUrl: VIDEO });
    expect(parsed(result)).toEqual({ ...parsed(content), sheets: [CHART], youtubeUrl: VIDEO });
    expect(result).toContain(`---\n## YouTube\n${VIDEO}\n\n## Sheet Music\n- [${CHART.label}](${CHART.url})`);
    expect(lineDiff(content, result).removed).toEqual([]);
  });

  it('changes a video named among the facts', () => {
    const content = `**Key:** G\n**YouTube:** ${VIDEO}\n---\n## Verse 1\n${VERSE}\n`;
    const url = 'https://www.youtube.com/shorts/madeUpVid02';
    expect(change(content, 'youtubeUrl', url)).toBe(content.replace(VIDEO, url));
    expect(change(content, 'youtubeUrl', '')).toBe(content.replace(`**YouTube:** ${VIDEO}\n`, ''));
  });

  it('puts the video section before a link pasted in the lyrics', () => {
    const content = `## Verse 1\nhttps://youtu.be/pastedVid01\n`;
    const result = change(content, 'youtubeUrl', VIDEO);
    expect(parsed(result).youtubeUrl).toBe(VIDEO);
    expect(read(result).sections).toEqual(read(content).sections);
  });

  it('changes a chart link that stands outside the files section', () => {
    const content = `**Key:** G\n[${CHART.label}](${CHART.url})\n---\n## Verse 1\n${VERSE}\n`;
    const renamed = { label: 'Chord Chart (C)', url: CHART.url };
    expect(change(content, 'sheets', [renamed])).toBe(content.replace(CHART.label, renamed.label));
    // A name the page would not read there goes into a files section.
    const bass = { label: 'Bass part', url: 'https://files.example/bass' };
    expect(parsed(change(content, 'sheets', [bass])).sheets).toEqual([bass]);
  });

  it('keeps the words around a link it changes', () => {
    const content = `## Sheet Music\n* [${LEAD.label}](${LEAD.url}) (capo 2)\n`;
    const renamed = { ...LEAD, label: 'Lead' };
    expect(change(content, 'sheets', [renamed])).toBe(content.replace(LEAD.label, renamed.label));
    expect(change(content, 'sheets', [renamed, CHART])).toContain(`\n* [${CHART.label}](${CHART.url})`);
  });

  it('writes the one Key line of two', () => {
    const content = `${FACTS.key}\n**Original Key:** A\n---\n`;
    expect(change(content, 'key', 'D')).toBe('**Key:** D\n**Original Key:** A\n---\n');
    expect(change(content, 'key', '')).toBe('---\n');
  });
});

describe('the video and what stands around it', () => {
  const VIDEO_HEAD = `**Key:** G\n---\n## Verse 1\n${VERSE}\n\n---\n## YouTube\n`;

  it('is cleared without the chart link of its section', () => {
    const content = `${VIDEO_HEAD}${VIDEO}\n[${CHART.label}](${CHART.url})\n`;
    const result = change(content, 'youtubeUrl', '');
    expect(result).toBe(content.replace(`${VIDEO}\n`, ''));
    expect(parsed(result).sheets).toEqual([CHART]);
    expect(read(result)).toEqual({ ...read(content), youtubeUrl: '' });
  });

  it('is cleared without the note of its section, which becomes no lyrics', () => {
    const content = `${VIDEO_HEAD}${VIDEO}\nStart at 1:00\n`;
    const result = change(content, 'youtubeUrl', '');
    expect(result).toBe(content.replace(`${VIDEO}\n`, ''));
    expect(read(result).sections).toEqual(read(content).sections);
    expect(change(result, 'youtubeUrl', VIDEO)).toContain(`## YouTube\n${VIDEO}\nStart at 1:00\n`);
  });

  it('is read from its link line, and only the address there changes', () => {
    const content = `${VIDEO_HEAD}acoustic version\nOur version: ${VIDEO}\n`;
    expect(read(content).youtubeUrl).toBe(VIDEO);
    const url = 'https://youtu.be/madeUpVid02';
    expect(change(content, 'youtubeUrl', url)).toBe(content.replace(VIDEO, url));
  });

  it('is found when written without https, and replaced where it stands', () => {
    const content = `${VIDEO_HEAD}youtu.be/madeUpVid01\n`;
    expect(read(content).youtubeUrl).toBe('youtu.be/madeUpVid01');
    const url = 'https://youtu.be/madeUpVid02';
    const result = change(content, 'youtubeUrl', url);
    expect(result).toBe(content.replace('youtu.be/madeUpVid01', url));
    expect(parsed(result).youtubeUrl).toBe(url);
  });

  it('is not a reference that holds no address', () => {
    const content = `**Key:** G\n**Reference:** Psalm 23\n---\n## YouTube\n${VIDEO}\n`;
    expect(read(content).youtubeUrl).toBe(VIDEO);
    const url = 'https://youtu.be/madeUpVid02';
    expect(change(content, 'youtubeUrl', url)).toBe(content.replace(VIDEO, url));
    expect(change(content, 'youtubeUrl', '')).toBe('**Key:** G\n**Reference:** Psalm 23\n---\n');
  });

  it.each(['YouTube', 'You Tube', 'YouTube link', 'Video', 'Reference', 'Reference Video:'])('is read under the heading %s', (heading) => {
    const content = `## Verse 1\nla\n## ${heading}\n${VIDEO}\n`;
    expect(read(content)).toMatchObject({ youtubeUrl: VIDEO, sections: [{ title: 'Verse 1', content: 'la' }] });
    expect(parsed(content).youtubeUrl).toBe(VIDEO);
  });

  it.each(['YouTube', 'Video', 'YouTube URL', 'Reference Video', 'Reference'])('is read from the fact %s, before a pasted link', (label) => {
    const content = `**${label}:** ${VIDEO}\n---\n## Verse 1\nhttps://youtu.be/pastedVid01\n`;
    expect(read(content).youtubeUrl).toBe(VIDEO);
    expect(parsed(content).youtubeUrl).toBe(VIDEO);
  });

  it('keeps lyrics under a video heading that holds no address', () => {
    expect(read('## Video\nla la\n').sections).toEqual([{ title: 'Video', content: 'la la' }]);
  });
});

describe('lines among the lyrics that are not lyrics', () => {
  const NOTE = '**Note:** softly';
  const content = `## Verse 1\nla\n${FACTS.key}\n${NOTE}\nle\n## Chorus\nho\n`;

  it('keeps the fact lines when their section changes, moves or goes', () => {
    const [verse, chorus] = read(content).sections;
    expect(verse.content).toBe('la\nle');
    for (const next of [[{ ...verse, content: 'la\nlo' }, chorus], [chorus], [chorus, verse], [{ ...verse, title: 'Intro' }, chorus]]) {
      const result = change(content, 'sections', next);
      expect(read(result)).toMatchObject({ key: 'G', sections: next });
      expect(result.split('\n').filter((line) => line === NOTE)).toHaveLength(1);
      expect(result.split('\n').filter((line) => line === FACTS.key)).toHaveLength(1);
    }
  });

  const LINK = `[${CHART.label}](${CHART.url})`;
  const charted = `**Key:** G\n---\n## Chorus\nho\n\n${LINK}\n---\n## YouTube\n${VIDEO}\n`;

  it('shows a chart link among the lyrics as a file, as the page does', () => {
    expect(read(charted)).toMatchObject({ sheets: [CHART], sections: [{ title: 'Chorus', content: 'ho' }] });
    expect(parsed(charted).sheets).toEqual([CHART]);
  });

  it('renames and removes it where it stands', () => {
    const renamed = { ...CHART, label: 'Chord Chart (C)' };
    expect(change(charted, 'sheets', [renamed])).toBe(charted.replace(CHART.label, renamed.label));
    const removed = change(charted, 'sheets', []);
    expect(removed).toBe(charted.replace(`${LINK}\n`, ''));
    expect(parsed(removed).sheets).toEqual([]);
  });

  it('keeps it when the words change or the section goes', () => {
    for (const next of [[{ title: 'Chorus', content: 'hey' }], []]) {
      const result = change(charted, 'sections', next);
      expect(read(result)).toMatchObject({ sheets: [CHART], sections: next });
    }
  });

  it('keeps a verse whose words start with a bracket and end with a link', () => {
    const verse = { title: 'Verse 1', content: '[x2] Paper lanterns [listen](https://files.example/l)' };
    const result = change('**Key:** G\n---\n', 'sections', [verse]);
    expect(read(result).sections).toEqual([verse]);
    const page = jest.requireActual<Record<string, (item: object) => { sections: unknown[] }>>('../library').toSongPage({ Id: 1, Content: result });
    expect(page.sections).toHaveLength(1);
  });

  it('leaves a section with an odd line end as it is when another changes', () => {
    const odd = `## Verse 1\nla\u{2028}le\n## Chorus\nho\n`;
    const next = read(odd).sections.with(1, { title: 'Chorus', content: 'hey' });
    expect(change(odd, 'sections', next)).toBe(odd.replace('ho\n', 'hey\n'));
  });
});

describe('lyrics with no heading behind the video', () => {
  it.each([
    ['a video section', `**Key:** G\n---\n## YouTube\n${VIDEO}\n\n## Verse 1\nla\n`],
    ['a files section', `**Key:** G\n---\n## Sheet Music\n- [${LEAD.label}](${LEAD.url})\n\n## Verse 1\nla\n`],
  ])('go before %s that comes first, and stay lyrics', (_name, content) => {
    const next = [{ title: '', content: 'intro words' }, ...read(content).sections];
    const result = change(content, 'sections', next);
    expect(read(result)).toEqual({ ...read(content), sections: next });
    expect(lineDiff(content, result).removed).toEqual([]);
  });
});

describe('lines the form has to tell apart', () => {
  it('changes and removes two files on one line', () => {
    const content = '## Sheet Music\n[A](https://f.example/1) | [Bass](https://f.example/2)\n';
    const a = { label: 'A longer name', url: 'https://f.example/1' };
    const bass = { label: 'Bass guitar part', url: 'https://f.example/2' };
    expect(change(content, 'sheets', [a, bass])).toBe(
      '## Sheet Music\n[A longer name](https://f.example/1) | [Bass guitar part](https://f.example/2)\n',
    );
    expect(parsed(change(content, 'sheets', [bass])).sheets).toEqual([bass]);
  });

  it.each([
    ['one label twice', '**Key:** G\n**Key:** A\n---\n', 'A', '**Key:** G\n**Key:** D\n---\n'],
    ['an empty label before its alias', '**Key:**\n**Original Key:** A\n---\n', 'A', '**Key:**\n**Original Key:** D\n---\n'],
  ])('reads and writes the Key line the page reads: %s', (_name, content, key, written) => {
    expect(read(content).key).toBe(key);
    expect(parsed(content).key).toBe(key);
    expect(change(content, 'key', 'D')).toBe(written);
  });

  it.each(['Sheet', 'Chord', 'Chart', 'Lead', 'Vocal'])('takes a %s link outside the files section for a file', (word) => {
    const content = `**Key:** G\n[${word} part](https://files.example/x)\n---\n## Verse 1\nla\n`;
    const files = [{ label: `${word} part`, url: 'https://files.example/x' }];
    expect(read(content).sheets).toEqual(files);
    expect(parsed(content).sheets).toEqual(files);
  });
});

describe('the version note under a fact', () => {
  it.each(FACT_DETAILS)('stays when the %s is cleared and added again', (detail) => {
    const note = '(based on the recording by Quiet Harbor)';
    const versionNote = (text: string) => parseRockSongContent({ Id: 1, Title: 'Lantern', Content: text }).versionNote;
    const noted = USUAL.replace(FACTS.ccli, `${FACTS.ccli}\n${note}`);
    const song = read(noted);
    const none = { [detail]: detail === 'themes' ? [] : '' };
    const cleared = applySongEdit(noted, song, none);
    const back = applySongEdit(cleared, none, { [detail]: song[detail] });
    expect([noted, cleared, back].map(versionNote)).toEqual([note, note, note]);
  });
});
