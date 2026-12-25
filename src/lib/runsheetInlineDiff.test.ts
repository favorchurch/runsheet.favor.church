/** Runsheet 255: the service diff's computed cells with section headings. */
import { describe, expect, it } from '@jest/globals';
import type { RunsheetItemRow } from '@/types/Runsheet';
import { buildInlineDiffRows } from './runsheetInlineDiff';

const row = (id: number, title: string, duration: number, section = ''): RunsheetItemRow => ({
  id,
  title,
  order: id,
  duration,
  attributeValues: { ACTIVITYTITLE: title, ...(section ? { SECTION: section } : {}) },
});

describe('runsheet 255: inline diff with sections', () => {
  it('gives a heading its set time only, and keeps it out of the block above', () => {
    const rows = [row(1, 'Countdown', 10), row(2, 'Songs', 7, 'length:20'), row(3, 'Prayer', 0), row(4, 'Welcome', 0, 'none'), row(5, 'MC', 5)];
    const diff = buildInlineDiffRows({
      sourceRows: rows,
      targetRows: rows,
      targetChannelId: 2,
      columns: [],
      sourceStartTime: '8:00:00 AM',
      targetStartTime: '8:00:00 AM',
    });
    expect(diff.map((r) => [r.cells.START.sourceValue, r.cells.DURATION.sourceValue])).toEqual([
      ['8:00:00 AM', '00:10:00'],
      ['', '20 min'],
      ['8:10:00 AM', ''],
      ['', ''],
      ['8:30:00 AM', '00:05:00'],
    ]);
  });
});
