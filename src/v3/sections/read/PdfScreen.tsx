import { execFile } from 'child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import React from 'react';
import { promisify } from 'util';
import type { RunsheetExportModel } from '@/lib/runsheetExport/model';
import { renderRunsheetPdf } from '@/lib/runsheetExport/pdfDocument';

export interface PdfExport {
  label: string;
  model: RunsheetExportModel;
}

/**
 * A picture of each page of a PDF, as base64 PNG, drawn by Ghostscript. The app has no PDF rasterizer and
 * a headless browser shows none, so this dev fixture needs `gs` on the machine that serves it.
 */
async function pagePictures(pdf: Buffer): Promise<string[]> {
  const dir = await mkdtemp(path.join(tmpdir(), 's255-pdf-'));
  try {
    const source = path.join(dir, 'export.pdf');
    await writeFile(source, pdf);
    await promisify(execFile)('gs', [
      '-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-sDEVICE=png16m', '-r110', '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4',
      `-sOutputFile=${path.join(dir, 'page-%03d.png')}`, source,
    ]);
    const pages = (await readdir(dir)).filter((name) => name.endsWith('.png')).sort();
    return Promise.all(pages.map(async (name) => (await readFile(path.join(dir, name))).toString('base64')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Every page of each export, from the same renderer the export buttons use. */
export async function PdfScreen({ exports }: { exports: PdfExport[] }) {
  const rendered = await Promise.all(
    exports.map(async ({ label, model }) => ({ label, pages: await pagePictures(await renderRunsheetPdf(model)) })),
  );
  return (
    <main className="min-h-dvh bg-slate-600 p-2">
      {rendered.map(({ label, pages }) => (
        <section key={label} className="mx-auto mb-4 max-w-5xl">
          <h2 className="my-2 text-sm font-semibold text-white">{label}</h2>
          {pages.map((page, index) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={index}
              data-testid="pdf-page"
              alt={`${label}, page ${index + 1}`}
              src={`data:image/png;base64,${page}`}
              className="mb-2 block h-auto w-full bg-white"
            />
          ))}
        </section>
      ))}
    </main>
  );
}
