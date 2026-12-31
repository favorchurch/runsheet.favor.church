/** How the source template's rows become the rows of "Sunday Template". */
import { describe, expect, it } from '@jest/globals';
import { TemplateShapeError, describeRows, planSundayTemplate, type SourceRow } from './plan';

type Spec = [title: string, minutes: number, extra?: Record<string, string>];

const rows = (spec: Spec[]): SourceRow[] =>
  spec.map(([title, minutes, extra], index) => ({ id: index + 1, title, values: { DURATION: String(minutes), ...extra } }));

const SPEC: Spec[] = [
  ['Doors Open', 60],
  ['Fast Songs', 15],
  ['', 0],
  ['', 0],
  ['MC 1', 3],
  ['Slow Songs', 20],
  ['', 0],
  ['', 0],
  ['MC2 and Offering', 5],
];

const clock = (minutes: number) => `+${minutes}`;
const plan = (spec: Spec[]) => planSundayTemplate(rows(spec), clock);
const withRow = (index: number, row: Spec) => SPEC.map((old, i) => (i === index ? row : old));
const without = (index: number) => SPEC.filter((_, i) => i !== index);

describe('planSundayTemplate', () => {
  it('fits a template whose times already match', () => {
    const result = plan(SPEC);
    expect(result.mismatches).toEqual([]);
    expect(result.moved).toEqual([]);
    expect(result.rows.map((row) => row.title)).toEqual([
      'Pre-service', 'Doors Open', 'Fast Songs', 'Song 1', 'Song 2', 'Welcome', 'MC 1', 'Slow Songs', 'Song 3', 'Song 4',
      'Message', 'MC2 and Offering',
    ]);
  });

  it('reports rows that move when Fast Songs would not end at 75 minutes by itself', () => {
    const result = plan(withRow(0, ['Doors Open', 55]));
    expect(result.mismatches).toEqual([
      'Fast Songs: its songs stop short of its end at +75 by 5 min.',
      '3 row(s) start at another time than in the source template.',
    ]);
    expect(result.moved.map((row) => [row.title, row.from, row.to])).toEqual([
      ['MC 1', 70, 75],
      ['Slow Songs', 73, 78],
      ['MC2 and Offering', 93, 98],
    ]);
  });

  it('reports a section its songs do not fill although no row moves', () => {
    const result = plan([['Doors Open', 55], ['Fast Songs', 20], ...SPEC.slice(2)]);
    expect(result.moved).toEqual([]);
    expect(result.mismatches).toEqual(['Fast Songs: its songs stop short of its end at +75 by 5 min.']);
  });

  it.each([1, 2, 3])('gives Slow Songs 10 minutes for each of its songs: %i', (songs) => {
    const slow = Array.from({ length: songs }, (): Spec => ['', 0]);
    const result = plan([...SPEC.slice(0, 5), ['Slow Songs', songs * 10], ...slow, ...SPEC.slice(8)]);
    expect(result.rows.find((row) => row.title === 'Slow Songs')!.values).toMatchObject({ DURATION: '0', SECTION: `length:${songs * 10}` });
    expect(result.mismatches).toEqual([]);
    expect(result.moved).toEqual([]);
  });

  it('moves no row of the live Manila template, read 2026-12-28', () => {
    const live: Array<[start: string, title: string, minutes: number]> = [
      ['8:00', 'Runsheet Huddle', 10],
      ['8:10', 'All-In Huddle', 15],
      ['8:25', 'All Teams Prep Doors Open', 5],
      ['8:30', 'Doors Open', 26],
      ['8:56', 'Pre-roll Starts', 4],
      ['9:00', 'Fast Songs', 15],
      ['9:15', 'New Segment', 0],
      ['9:15', 'New Segment', 0],
      ['9:15', 'MC1', 3],
      ['9:18', 'Slow Songs', 30],
      ['9:48', 'New Segment', 0],
      ['9:48', 'New Segment', 0],
      ['9:48', 'New Segment', 0],
      ['9:48', 'MC2', 5],
      ['9:53', 'Just A Minute', 1],
      ['9:54', 'Sermon', 45],
      ['10:39', 'Ministry Time / Salvation Altar Call', 15],
      ['10:54', 'Wrap-up & Announcements', 2],
    ];
    const at = (minutes: number) => `${8 + Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
    const result = planSundayTemplate(rows(live.map(([, title, minutes]): Spec => [title, minutes])), at);

    expect(result.mismatches).toEqual([]);
    expect(result.moved).toEqual([]);
    const lines = describeRows(result.rows, at).map((line) => line.trim());
    expect(lines.filter((_, i) => result.rows[i].sourceId !== null && !result.rows[i].song).map((line) => line.split(' ')[0])).toEqual(
      live.filter(([, title]) => title !== 'New Segment').map(([start]) => start),
    );
    expect(lines).toContain('9:18  [Slow Songs]  30 min');
    expect(lines.at(-1)).toBe('10:54  Wrap-up & Announcements  2 min');
  });

  it('reports the rows that move when Slow Songs had another time than its songs need', () => {
    const result = plan(withRow(5, ['Slow Songs', 30]));
    expect(result.mismatches).toEqual(['1 row(s) start at another time than in the source template.']);
    expect(result.moved).toEqual([{ title: 'MC2 and Offering', from: 108, to: 98 }]);
  });

  it('counts a timed row before MC1 as part of Fast Songs', () => {
    const result = plan([...SPEC.slice(0, 4), ['Video', 2], ...SPEC.slice(4)]);
    expect(result.mismatches[0]).toBe('Fast Songs: its songs run past its end at +75 by 2 min.');
    expect(result.moved[0]).toEqual({ title: 'MC 1', from: 77, to: 75 });
  });

  it('keeps the title of a song row that already has it, without its linked song', () => {
    const result = plan(withRow(3, ['Song 2', 0, { ACTIVITYTITLE: '<p>Song 2</p>', SONGITEMID: '9' }]));
    expect(result.notes).toEqual(['"Song 2" loses its linked song.']);
    expect(result.rows[4].values).toEqual({ ACTIVITYTITLE: '<p>Song 2</p>', SONGITEMID: '0', DURATION: '10' });
  });

  it('notes a title and a linked song it replaces', () => {
    const result = plan(withRow(2, ['Way Maker', 0, { SONGITEMID: '9' }]));
    expect(result.notes).toEqual(['"Way Maker" becomes Song 1 and loses its linked song.']);
    expect(result.rows[3].values).toMatchObject({ ACTIVITYTITLE: 'Song 1', SONGITEMID: '0' });
  });

  it('names slow songs on from the fast ones, whatever they were called', () => {
    const result = plan(withRow(7, ['Goodness of God', 0, { SONGITEMID: '9' }]));
    expect(result.notes).toEqual(['"Goodness of God" becomes Song 4 and loses its linked song.']);
    expect(result.rows[9]).toMatchObject({ title: 'Song 4', values: { ACTIVITYTITLE: 'Song 4', SONGITEMID: '0', DURATION: '10' } });
  });

  it('leaves a third untimed row under Fast Songs as it is', () => {
    const result = plan([...SPEC.slice(0, 4), ['', 0], ...SPEC.slice(4)]);
    expect(result.rows[5]).toMatchObject({ title: '', song: false, values: { DURATION: '0' } });
    expect(result.mismatches).toEqual([]);
  });

  it('names a timed row that it does not take as a song', () => {
    const result = plan([...SPEC.slice(0, 8), ['Prayer', 2], ...SPEC.slice(8)]);
    expect(result.notes).toEqual(['Under Slow Songs, "Prayer" (2 min) has its own time and is not taken as a song.']);
    expect(result.mismatches[0]).toBe('Slow Songs: its songs run past its end at +98 by 2 min.');
  });

  it('does not change the rows it was given', () => {
    const source = rows(SPEC);
    const before = JSON.stringify(source);
    planSundayTemplate(source, clock);
    expect(JSON.stringify(source)).toBe(before);
  });

  it.each<[string, Spec[], RegExp]>([
    ['there is no source row', [], /exactly one "Fast Songs" row and has 0/],
    ['there are two Fast Songs', [...SPEC, ['Fast Songs', 5]], /has 2/],
    ['there is no MC2', without(8), /"MC2"/],
    ['the order is another', [...without(4), ['MC1', 3]], /in that order/],
    ['Fast Songs has one song row', without(3), /Fast Songs has 1 song row/],
    ['the Fast Songs rows are timed', withRow(2, ['', 5]), /Fast Songs has 0 song row.*Rows with their own time there: "\(no title\)" \(5 min\)/],
    ['the Slow Songs rows are timed', withRow(6, ['Way Maker', 5]), /Slow Songs has 0 song row.*"Way Maker" \(5 min\)/],
    ['Slow Songs has no rows', SPEC.filter((_, i) => i !== 6 && i !== 7), /Slow Songs has 0 song row\(s\) with no time under it; it needs at least 1\.$/],
  ])('refuses when %s', (_name, spec, message) => {
    expect(() => plan(spec)).toThrow(TemplateShapeError);
    expect(() => plan(spec)).toThrow(message);
  });
});
