/** Runsheet 522: an activity stays whole on its page, read from the pages the PDF library really lays out. */
import { describe, expect, it } from '@jest/globals';
import React from 'react';
import { pdf, type DocumentProps } from '@react-pdf/renderer';
import type { RunsheetDetails } from '@/types/Runsheet';
import { buildRunsheetExportModel } from './model';
import { initializeExportFonts, RunsheetPdfDocument } from './pdfDocument';

const NOTES = ['DETAIL', 'LIGHTING', 'AUDIO', 'BAND', 'SCREENS'];

const activity = (id: number, title: string, notes: string, everyColumn = false) => ({
  id,
  title,
  order: id,
  duration: 5,
  attributeValues: {
    ACTIVITYTITLE: title,
    ...Object.fromEntries(NOTES.map((key, i) => [key, everyColumn || i === 0 ? notes : ''])),
  } as Record<string, string>,
});

const details = (items: ReturnType<typeof activity>[], columns = 5): RunsheetDetails => ({
  channelId: 9,
  name: 'MNL Crowne // November 22, 2026 // 9AM',
  startTime: '8:00:00 AM',
  contentChannelTypeId: 13,
  columns: NOTES.slice(0, columns).map((key, i) => ({ id: 101 + i, key, name: key })),
  items,
});

interface Box { top: number; height: number }
interface LaidOut { type: string; value?: string; box?: Box; lines?: { string: string }[]; children?: LaidOut[] }

/** Each page's rows, as laid out: the text of each cell, and whether the row ends above the page's bottom margin. */
async function pages(source: RunsheetDetails): Promise<{ cells: string[]; fits: boolean }[][]> {
  initializeExportFonts();
  let laidOut: LaidOut | undefined;
  const document = RunsheetPdfDocument({ model: buildRunsheetExportModel(source) }) as React.ReactElement<DocumentProps>;
  const onRender = (result: unknown) => {
    laidOut = (result as { _INTERNAL__LAYOUT__DATA_: LaidOut })._INTERNAL__LAYOUT__DATA_;
  };
  await pdf(React.cloneElement(document, { onRender })).toBuffer().then((stream) => new Promise<void>((done, fail) => {
    stream.on('end', done);
    stream.on('error', fail);
    stream.resume();
  }));
  const textOf = (node: LaidOut): string => (node.lines ? node.lines.map((line) => line.string).join('') : (node.children ?? []).map(textOf).join(''));
  return (laidOut?.children ?? []).map((page) => {
    // The table is the last View of the page that is not repeated; its rows are Views of cells.
    const table = (page.children ?? []).filter((node) => node.type === 'VIEW').at(-1)!;
    return (table.children ?? []).map((row) => ({
      cells: (row.children ?? []).map(textOf),
      fits: table.box!.top + row.box!.top + row.box!.height <= 595.28 - 36 + 0.5,
    }));
  });
}

/** Without spaces and line ends, and without the hyphens the PDF puts where it cuts a long word. */
const plain = (text: string) => text.replace(/[\s-]+/g, '');

describe('runsheet 522: activities in the PDF', () => {
  it('keeps an activity whole wherever the page ends', async () => {
    const notes = Array.from({ length: 12 }, (_, i) => `Line ${i + 1}`).join('<br>');
    for (let before = 15; before <= 30; before += 3) {
      const items = Array.from({ length: before }, (_, i) => activity(i + 1, `Filler ${i + 1}`, 'cue'));
      items.push(activity(100, 'Ministry time', notes), activity(101, 'Dismissal', 'cue'));
      const laid = await pages(details(items));
      const rows = laid.flat();
      expect(rows).toHaveLength(before + 2);
      expect(rows.every((row) => row.fits)).toBe(true);
      const ministry = rows.filter((row) => row.cells.includes('Ministry time'));
      expect(ministry).toHaveLength(1);
      expect(plain(ministry[0].cells.join(''))).toContain('Line1Line2Line3Line4Line5Line6Line7Line8Line9Line10Line11Line12');
    }
  });

  it.each([
    ['one long paragraph', 'Word and another longer word. '.repeat(160)],
    ['many short lines', Array.from({ length: 130 }, (_, i) => `Cue ${i + 1}`).join('<br>')],
    ['one unbroken address', 'https://example.org/' + 'abcdefghij'.repeat(120)],
  ])('repeats the start and title of an activity longer than a page, and loses none of it: %s', async (_name, notes) => {
    const laid = await pages(details([activity(1, 'Opening', 'cue'), activity(2, 'Long rehearsal', notes), activity(3, 'Dismissal', 'cue')]));
    const parts = laid.flat().filter((row) => row.cells[2].startsWith('Long rehearsal'));
    expect(laid.length).toBeGreaterThan(1);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.map((row) => row.cells.slice(0, 3).join('|'))).toEqual(
      parts.map((_, i) => `8:05:00 AM|00:05:00|Long rehearsal`),
    );
    // Each page starts with a time and a title.
    expect(laid.every((rows) => rows[0].cells[0] !== '' && rows.every((row) => row.fits))).toBe(true);
    expect(plain(parts.map((row) => row.cells[3]).join(''))).toBe(plain(notes.replaceAll('<br>', '')));
    // No row is left without a title.
    expect(laid.flat().every((row) => row.cells[2] !== '')).toBe(true);
  });

  it.each([
    ['a long title', { name: 'Combined thanksgiving and dedication service '.repeat(14) + '// November 22, 2026 // 9AM' }],
    ['a long subtitle', { subtitle: 'Please read all of this before the service starts, every one of you. '.repeat(40) }],
    ['both, and long column names', { name: 'WWWW MMMM '.repeat(30) + '// November 22, 2026 // 9AM', subtitle: 'WWWW MMMM '.repeat(120), long: true }],
  ])('still ends, and keeps every row on the page, under a tall header: %s', async (_name, { long, ...header }: { name?: string; subtitle?: string; long?: boolean }) => {
    for (const times of [4, 16, 24, 28, 32, 36, 48]) {
      const notes = Array.from({ length: times }, (_, i) => `Line ${i + 1}`).join('<br>');
      const source = details([activity(1, 'Opening', 'cue'), activity(2, 'Ministry time', notes), activity(3, 'Dismissal', 'cue')]);
      if (long) source.columns = source.columns!.map((column) => ({ ...column, name: 'Overlay and broadcast '.repeat(3) }));
      const rows = (await pages({ ...source, ...header })).flat();
      expect({ times, fits: rows.every((row) => row.fits) }).toEqual({ times, fits: true });
      expect(plain(rows.filter((row) => row.cells.includes('Ministry time')).map((row) => row.cells[3]).join(''))).toBe(plain(notes.replaceAll('<br>', '')));
    }
  }, 60_000);

  it('still ends when a section heading has a very long title or long notes', async () => {
    for (const [title, notes] of [['Songs of thanksgiving '.repeat(120), ''], ['WWWW MMMM '.repeat(90), 'cue'], ['Songs', 'word '.repeat(1500)], ['Songs of praise '.repeat(60), 'word '.repeat(400)]]) {
      const heading = activity(2, title.trim(), notes.trim());
      heading.attributeValues.SECTION = 'none';
      const laid = await pages(details([activity(1, 'Opening', 'cue'), heading, activity(3, 'Dismissal', 'cue')]));
      expect(plain(laid.flat().map((row) => row.cells.join('')).join(''))).toContain('Dismissal');
      expect(laid.flat().every((row) => row.fits)).toBe(true);
    }
  }, 60_000);

  it.each([
    ['wide capitals', 'WWWW MMMMM '],
    ['Korean', '찬양과 기도 시간입니다 '],
    ['long words', 'Transubstantiation '],
    ['ordinary words', 'The band plays on while the team walks up '],
  ])('never lets a row run past the page, at any width and length: %s', async (_name, words) => {
    for (const columns of [1, 3, 5]) {
      for (const times of [5, 19, 36, 49, 80, 160]) {
        const rows = (await pages(details([activity(1, 'Opening', words.repeat(times).trim(), true)], columns))).flat();
        expect({ columns, times, fits: rows.every((row) => row.fits) }).toEqual({ columns, times, fits: true });
      }
    }
  }, 60_000);
});
