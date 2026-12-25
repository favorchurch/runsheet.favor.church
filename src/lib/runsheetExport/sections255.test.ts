/** Runsheet 255: the Classic export model and the printed page with section headings. */
import { describe, expect, it } from '@jest/globals';
import React from 'react';
import { sectionDetails } from '@/v3/sections/fixtures/rows';
import type { RunsheetDetails } from '@/types/Runsheet';
import { buildRunsheetExportModel, type RunsheetExportModel } from './model';
import { RunsheetPdfDocument, renderRunsheetPdf } from './pdfDocument';

const row = (id: number, title: string, duration: number, section = '', note = '') => ({
  id,
  title,
  order: id,
  duration,
  attributeValues: { ACTIVITYTITLE: title, DESCRIPTION: note, ...(section ? { SECTION: section } : {}) },
});

const details: RunsheetDetails = {
  channelId: 9,
  name: 'MNL Crowne // November 22, 2026 // 9AM',
  startTime: '8:00:00 AM',
  contentChannelTypeId: 13,
  columns: [{ id: 101, key: 'DESCRIPTION', name: 'Detail' }],
  items: [
    row(1, 'Countdown', 10),
    row(2, 'Songs', 7, 'end:30', 'Full band'),
    row(3, 'Joy', 5),
    row(4, 'Welcome', 0, 'none'),
    row(5, 'MC', 5),
  ],
};

/** The text of each element the document draws as one block, outermost first. */
function textOf(node: React.ReactNode): string {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return '';
  return textOf(typeof node.type === 'function' ? (node.type as (p: object) => React.ReactNode)(node.props) : node.props.children);
}

/** Every View of the page that holds a row, as its texts joined with "|". */
function printedRows(model: RunsheetExportModel): string[] {
  const texts = (node: React.ReactNode): string[] => {
    if (Array.isArray(node)) return node.flatMap(texts);
    if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return [];
    if (typeof node.type === 'function') return texts((node.type as (p: object) => React.ReactNode)(node.props));
    if (node.type === 'TEXT') return [textOf(node.props.children)];
    return texts(node.props.children);
  };
  const rows: string[] = [];
  const visit = (node: React.ReactNode) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return;
    const key = node.key;
    if (key !== null && model.rows.some((r) => String(r.id) === key)) rows.push(texts(node).join('|'));
    else visit(node.props.children);
  };
  visit(RunsheetPdfDocument({ model }));
  return rows;
}

describe('runsheet 255: the Classic export with sections', () => {
  const model = buildRunsheetExportModel(details);

  it('gives a heading its set time and no start or duration, and counts activity time once', () => {
    expect(model.rows.map((r) => [r.activityTitle, r.start, r.duration, r.section?.setTime])).toEqual([
      ['Countdown', '8:00:00 AM', '00:10:00', undefined],
      ['Songs', '', '', 'Ends 8:30 AM'],
      ['Joy', '8:10:00 AM', '00:05:00', undefined],
      ['Welcome', '', '', ''],
      ['MC', '8:30:00 AM', '00:05:00', undefined],
    ]);
    expect(model.totalDuration).toBe('00:20:00');
  });

  it('prints a heading as one line with its title, set time and notes', () => {
    expect(printedRows(model)).toEqual([
      '8:00:00 AM|00:10:00|Countdown|',
      'Songs|Ends 8:30 AM|Detail: Full band',
      '8:10:00 AM|00:05:00|Joy|',
      'Welcome',
      '8:30:00 AM|00:05:00|MC|',
    ]);
  });

  it('prints no "over" or "free" for songs that miss the set time', () => {
    for (const scene of ['over', 'free'] as const) {
      const printed = printedRows(buildRunsheetExportModel(sectionDetails(scene))).join('\n');
      expect(printed).toContain('Ends 9:15 AM');
      expect(printed).not.toMatch(/\b(over|free)\b/i);
    }
  });

  /** The View a printed heading is drawn in, with its page-break settings. */
  function headingView(title: string, note: string) {
    const printed = buildRunsheetExportModel({ ...details, items: [row(1, title, 0, 'none', note)] });
    const found: { wrap?: boolean; minPresenceAhead?: number }[] = [];
    const visit = (node: React.ReactNode) => {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!React.isValidElement<{ children?: React.ReactNode; minPresenceAhead?: number; wrap?: boolean }>(node)) return;
      if (node.props.minPresenceAhead !== undefined) found.push(node.props);
      visit(typeof node.type === 'function' ? (node.type as (p: object) => React.ReactNode)(node.props) : node.props.children);
    };
    visit(RunsheetPdfDocument({ model: printed }));
    return found[0];
  }

  it('keeps a heading whole on its page, unless its notes are too tall for one', () => {
    expect(headingView('Songs', 'Full band')).toMatchObject({ wrap: false, minPresenceAhead: 30 });
    expect(headingView('Songs', 'word '.repeat(1000))).toMatchObject({ wrap: true });
    // Many short lines are as tall as one long one, at far fewer characters.
    expect(headingView('Songs', Array(60).fill('cue').join('<br>'))).toMatchObject({ wrap: true });
  });

  it('renders a PDF', async () => {
    const pdf = await renderRunsheetPdf(model);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });
});
