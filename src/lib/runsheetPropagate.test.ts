/** Runsheet 255: Classic's propagate never writes SECTION or removes another service's heading. */
import { describe, expect, it } from '@jest/globals';
import type { SiblingChannel } from '@/lib/runsheetSiblings';
import type { RunsheetItemRow } from '@/types/Runsheet';
import { buildPropagationPlan, type CandidateCellChange } from './runsheetPropagate';

const target: SiblingChannel = { channelId: 2, name: 'Sunday // 11AM', time: '11AM' } as SiblingChannel;

const row = (id: number, title: string, section = ''): RunsheetItemRow => ({
  id,
  title,
  order: id,
  duration: 5,
  attributeValues: { ACTIVITYTITLE: title, ...(section ? { SECTION: section } : {}) },
});

const change = (over: Partial<CandidateCellChange>): CandidateCellChange => ({
  itemId: 1,
  itemTitle: 'Songs',
  columnKey: 'DESCRIPTION',
  columnName: 'Detail',
  newValue: '',
  previousValue: '',
  ...over,
});

const planFor = (changes: CandidateCellChange[], source: RunsheetItemRow, counterpart: RunsheetItemRow) =>
  buildPropagationPlan(
    changes,
    new Map([[2, { matches: [{ sourceRow: source, targetRow: counterpart }] } as any]]),
    [target],
    [],
  ).targets[0].changes;

const removal = change({ columnKey: 'DELETED_ROW', columnName: 'Removed Segment', isDeletedRow: true });

describe('runsheet 255: propagate and sections', () => {
  it.each([
    ['a removed heading', row(1, 'Songs', 'end:75')],
    ['a removed activity of the same title', row(1, 'Songs')],
  ])('does not remove a heading in another service for %s', (_, source) => {
    const [planned] = planFor([removal], source, row(20, 'Songs', 'length:20'));
    expect(planned).toMatchObject({ targetItemId: null, status: 'unmatched', selected: false });
  });

  it('still removes an ordinary counterpart', () => {
    const [planned] = planFor([removal], row(1, 'Songs'), row(20, 'Songs'));
    expect(planned).toMatchObject({ targetItemId: 20, status: 'removed', selected: true });
  });

  it('never carries a SECTION cell, so a heading elsewhere is neither blanked nor retimed', () => {
    const changes = [change({ columnKey: 'SECTION', newValue: '', previousValue: 'end:75' }), change({ newValue: 'note' })];
    const planned = planFor(changes, row(1, 'Songs'), row(20, 'Songs', 'end:75'));
    expect(planned.map((c) => c.columnKey)).toEqual(['DESCRIPTION']);
  });
});
