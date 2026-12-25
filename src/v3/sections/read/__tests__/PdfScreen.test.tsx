/** Runsheet 255: the fixture screen that shows an export's pages. */
import { describe, expect, it, jest } from '@jest/globals';
import { writeFileSync } from 'fs';
import React from 'react';

jest.mock('@/lib/runsheetExport/pdfDocument', () => ({ renderRunsheetPdf: async () => Buffer.from('%PDF-') }));
// Stands in for Ghostscript: two page files, written out of order.
jest.mock('child_process', () => ({
  execFile: (_command: string, args: string[], done: (error: Error | null) => void) => {
    const out = args.find((arg) => arg.startsWith('-sOutputFile='))!.slice('-sOutputFile='.length);
    writeFileSync(out.replace('%03d', '002'), 'second');
    writeFileSync(out.replace('%03d', '001'), 'first');
    done(null);
  },
}));

type Node = React.ReactElement<{ children?: React.ReactNode; src?: string; style?: object }>;
const elements = (node: React.ReactNode): Node[] => {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  return [node as Node, ...elements((node as Node).props.children)];
};

describe('runsheet 255: PdfScreen', () => {
  it('shows every page of each export in order, styled by theme classes only', async () => {
    const { PdfScreen } = await import('../PdfScreen');
    const shown = elements(await PdfScreen({ exports: [{ label: 'Classic export', model: {} as never }] }));
    const pages = shown.filter((element) => element.type === 'img').map((img) => img.props.src);
    expect(pages).toEqual(['first', 'second'].map((text) => `data:image/png;base64,${Buffer.from(text).toString('base64')}`));
    // Raw colours and lengths belong in the theme (the V3 token rule).
    expect(shown.filter((element) => element.props.style)).toEqual([]);
  });
});
