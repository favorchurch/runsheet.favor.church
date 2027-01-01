import { describe, expect, it } from '@jest/globals';
import { parseRockSongContent } from '@/lib/songParser';
import { themeList } from '@/lib/v3/songs/library';
import { CHART, CHORUS, FACTS, LEAD, lineDiff, SHAPES, USUAL, VERSE, VIDEO } from './fixtures.testkit';
import { applySongEdit, editableSong, emptySong, type EditableSong, type SongChanges, type SongDetail } from './index';

const read = (content: string) => editableSong({ Title: 'Harbor Light', Content: content });

/** The song as the song page reads it. */
function parsed(content: string) {
  const song = parseRockSongContent({ Id: 1, Title: 'Harbor Light', Content: content });
  return {
    artist: song.artist ?? '',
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

const NEW: Omit<Parsed, 'sheets'> = {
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
