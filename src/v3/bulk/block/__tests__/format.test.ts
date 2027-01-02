/**
 * @jest-environment jsdom
 */
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { TableColumn } from '../../layout';
import { BLOCK_ATTR, blockHtml, blockText, cellText, clipData, takeBlock, type BlockSources } from '../format';
import { readBlock } from '../read';

/* Issue 671 E: a block as both clipboard forms, and the key of a copied song (K2). */

const TITLE: TableColumn = { key: 'ACTIVITYTITLE', label: 'Activity', kind: 'title', width: 'act' };
const MIN: TableColumn = { key: 'DURATION', label: 'Duration', kind: 'minutes', width: 'min' };
const PEOPLE: TableColumn = { key: 'PEOPLE', label: 'People', kind: 'people', width: 'ppl' };
const DETAIL: TableColumn = { key: 'DESCRIPTION', label: 'Detail', kind: 'rich', width: 'detail' };
const LED: TableColumn = { key: 'LED WALL', label: 'LED / Live screens', kind: 'rich', width: 'screens' };
const COLUMNS = [TITLE, MIN, PEOPLE, DETAIL, LED];

const activity = (id: number, over: Partial<PlanActivity> = {}): PlanActivity =>
  ({
    id,
    titleText: 'Fast Songs',
    durationMinutes: 2.5,
    songItemId: null,
    people: [{ key: 'PLATFORM', label: 'Anchor / Preacher', names: ['Ana Lopez', 'Sam Tan (guest)'] }],
    ...over,
  }) as PlanActivity;

const LINK = '<a href="https://example.org/plan" data-cell-url="https://example.org/plan" target="_blank" rel="noopener noreferrer" class="runsheet-cell-link">https://example.org/plan</a>';
const VALUES: Record<string, string> = {
  PLATFORM: 'Ana Lopez, Sam Tan (guest)',
  DESCRIPTION: '<p>Pray <strong>out</strong> of "worship"</p><ul><li><p>Tithes</p></li><li><p>New <em>people</em></p></li></ul>',
  'LED WALL': '<p>a &lt; b &amp; c</p>' + LINK,
};

const sources = (rows: PlanActivity[], over: Partial<BlockSources> = {}): BlockSources => ({
  rows,
  columns: COLUMNS,
  value: (_, key) => VALUES[key] ?? '',
  readOnly: false,
  ...over,
});
const table = (html: string) => new DOMParser().parseFromString(html, 'text/html').querySelector('table')!;
const cells = (html: string) => Array.from(table(html).querySelectorAll('td'));

it('copies a song with the key stored for this service, before one typed in the title, and never the library key', () => {
  const songs = { 1: [{ id: '911', title: 'Morning Mercies', key: 'E' }] };
  const song = (over: Partial<PlanActivity> & { songKeys?: string }) => {
    const [cell] = takeBlock({ r0: 0, r1: 0, c0: 0, c1: 0 }, sources([activity(1, { songItemId: 911, ...over })], { songs })).rows[0].cells;
    return cell.kind === 'title' ? cell.song : undefined;
  };
  expect(song({ titleText: 'Fast Songs (D)', songKeys: 'Bb-B' })).toEqual({ id: 911, title: 'Morning Mercies', key: 'Bb-B', original: 'E' });
  expect(song({ titleText: 'Fast Songs (D)' })).toEqual({ id: 911, title: 'Morning Mercies', key: 'D', original: 'E' });
  expect(song({})).toEqual({ id: 911, title: 'Morning Mercies', original: 'E' });
  // The reader refuses a whole block over a key in another form, so one typed straight into Rock is left out.
  for (const songKeys of ['bb', 'G major']) expect(song({ titleText: 'Fast Songs', songKeys })).toEqual({ id: 911, title: 'Morning Mercies', original: 'E' });
});

describe('the plain text of a block', () => {
  const block = takeBlock({ r0: 0, r1: 1, c0: 0, c1: 4 }, sources([activity(1), activity(2, { titleText: 'Say "Amen"', durationMinutes: 3 })]));

  it('has a tab between cells and a line a row, with a number for a duration and names with commas', () => {
    const [first, second] = [blockText(block).split('\n'), block.rows[1].cells.map(cellText)];
    expect(first[0].startsWith('Fast Songs\t2:30\tAna Lopez, Sam Tan (guest)\t"')).toBe(true);
    expect(second.slice(0, 3)).toEqual(['Say "Amen"', '3', 'Ana Lopez, Sam Tan (guest)']);
  });

  it('quotes a cell that holds a tab, a line break or a quote, so it stays one cell', () => {
    const small = takeBlock({ r0: 0, r1: 0, c0: 0, c1: 1 }, sources([activity(1, { titleText: 'A\t"B"\nC' })]));
    expect(blockText(small)).toBe('"A\t""B""\nC"\t2:30');
  });

  it('is the cell itself for one cell alone, never quoted', () => {
    const one = takeBlock({ r0: 0, r1: 0, c0: 0, c1: 0 }, sources([activity(1, { titleText: 'Say "Amen"' })]));
    expect(blockText(one)).toBe('Say "Amen"');
  });

  it('copies a value from before the editor as the cell shows it, in both forms', () => {
    const old = takeBlock({ r0: 0, r1: 0, c0: 3, c1: 3 }, sources([activity(1)], { value: () => '**Sermon**\nNotes' }));
    expect(blockText(old)).toBe('Sermon\nNotes');
    const [td] = cells(blockHtml(old));
    expect(td.querySelector('strong')?.textContent).toBe('Sermon');
    expect(td.querySelectorAll('br')).toHaveLength(1);
    expect(td.textContent).not.toContain('**');
  });

  it('keeps a cell link on a line of its own', () => {
    expect(cellText(block.rows[0].cells[4])).toBe('a < b & c\nhttps://example.org/plan');
  });

  it('gives a heading no duration', () => {
    const heading = takeBlock({ r0: 0, r1: 0, c0: 0, c1: 1 }, sources([activity(1, { titleText: 'Worship', section: {} as PlanActivity['section'] })]));
    expect(heading.rows[0].section).toBe(true);
    expect(blockText(heading)).toBe('Worship\t');
  });

  it('copies people as the plan names them for someone who may only read', () => {
    const block = takeBlock({ r0: 0, r1: 0, c0: 2, c1: 2 }, sources([activity(1)], { readOnly: true, value: () => '' }));
    expect(blockText(block)).toBe('Ana Lopez, Sam Tan (guest)');
  });
});

describe('the table of a block', () => {
  const block = takeBlock({ r0: 0, r1: 0, c0: 0, c1: 4 }, sources([activity(1, { titleText: '<b>Bold?</b>' })]));
  const html = blockHtml(block);

  it('is rows and cells with the text escaped', () => {
    expect(table(html).querySelectorAll('tr')).toHaveLength(1);
    expect(cells(html)).toHaveLength(5);
    expect(cells(html)[0].textContent).toBe('<b>Bold?</b>');
    expect(cells(html)[0].querySelector('b')).toBeNull();
  });

  it('keeps bold and lists as lines inside one cell, with no element that would start another row in Excel', () => {
    const detail = cells(html)[3];
    expect(detail.querySelector('strong')?.textContent).toBe('out');
    expect(detail.querySelector('em')?.textContent).toBe('people');
    expect(detail.querySelectorAll('p, ul, ol, li, div')).toHaveLength(0);
    expect(detail.innerHTML.split(/<br[^>]*>/).map((line) => line.replace(/<[^>]+>/g, ''))).toEqual(['Pray out of "worship"', '• Tithes', '• New people']);
    for (const br of Array.from(table(html).querySelectorAll('br'))) expect(br.getAttribute('style')).toBe('mso-data-placement:same-cell');
  });

  it('numbers a numbered list, nested ones indented', () => {
    const value = '<ol><li><p>One</p><ul><li><p>Under</p></li></ul></li><li><p>Two</p></li></ol>';
    const html = blockHtml(takeBlock({ r0: 0, r1: 0, c0: 3, c1: 3 }, sources([activity(1)], { value: () => value })));
    expect(cells(html)[0].textContent).toBe('1. One\xa0\xa0• Under2. Two');
    expect(cells(html)[0].querySelectorAll('br')).toHaveLength(2);
  });

  it('carries a safe cell link, and drops one that is not', () => {
    expect(cells(html)[4].querySelector('a')?.getAttribute('href')).toBe('https://example.org/plan');
    const bad = '<p>x</p><a data-cell-url="javascript:alert(1)" href="javascript:alert(1)">y</a>';
    const hostile = blockHtml(takeBlock({ r0: 0, r1: 0, c0: 3, c1: 3 }, sources([activity(1)], { value: () => bad })));
    expect(cells(hostile)[0].querySelector('a')).toBeNull();
    expect(cells(hostile)[0].innerHTML).not.toContain('javascript');
  });

  it('carries the block for Runsheet itself', () => {
    expect(table(html).getAttribute(BLOCK_ATTR)).toBeTruthy();
    expect(readBlock(clipData(block).html)?.rows).toHaveLength(1);
  });
});

describe('the song of a copied Activity cell', () => {
  const songs = { 1: [{ id: 911, title: 'Morning Mercies', key: 'Ab', bpm: 128 }] };
  const copy = (row: PlanActivity) => {
    const block = takeBlock({ r0: 0, r1: 0, c0: 0, c1: 0 }, sources([row], { songs }));
    return { block, ...clipData(block), cell: block.rows[0].cells[0] };
  };

  it('is a second line with the key typed in the title', () => {
    const { text, cell } = copy(activity(1, { titleText: 'Fast Songs (Bb-B)' }));
    expect(text).toBe('Fast Songs (Bb-B)\nMorning Mercies (Bb-B)');
    expect(cell).toMatchObject({ song: { id: 911, title: 'Morning Mercies', key: 'Bb-B' } });
  });

  it('has no key when only the library has one, in both clipboard forms (K2)', () => {
    const { text, html, cell } = copy(activity(1));
    expect(text).toBe('Fast Songs\nMorning Mercies');
    expect(cells(html)[0].textContent).toBe('Fast SongsMorning Mercies');
    // The block carries it apart, for the label in another service: never as the key played.
    expect(cell).toEqual({ kind: 'title', title: 'Fast Songs', song: { id: 911, title: 'Morning Mercies', original: 'Ab' } });
    expect(decodeURIComponent(table(html).getAttribute(BLOCK_ATTR)!)).not.toContain('"key":"Ab"');
  });

  it('takes the song id the activity holds, and none it does not know', () => {
    expect(copy(activity(1, { songItemId: 77 })).cell).toMatchObject({ song: { id: 77 } });
    const block = takeBlock({ r0: 0, r1: 0, c0: 0, c1: 0 }, sources([activity(1)], { songs: { 1: [{ id: 'song-1', title: 'Steadfast' }] } }));
    expect(block.rows[0].cells[0]).toEqual({ kind: 'title', title: 'Fast Songs', song: { title: 'Steadfast' } });
  });
});
