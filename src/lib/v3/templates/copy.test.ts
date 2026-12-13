import { describe, expect, it } from '@jest/globals';
import type { DynamicAttributeColumn, RunsheetItemRow } from '@/types/Runsheet';
import { buildTemplateCopyRows } from './copy';

const columns: DynamicAttributeColumn[] = [
  { id: 1, key: 'PLATFORM', name: 'Anchor / Preacher', fieldTypeId: 18 },
  { id: 2, key: 'HOST', name: 'Host', fieldTypeId: 18 },
  { id: 3, key: 'DESCRIPTION', name: 'Detail' },
  { id: 4, key: 'LIGHTING', name: 'Lighting' },
  { id: 5, key: 'SONGLIST', name: 'Songs' },
];

function row(partial: Partial<RunsheetItemRow>): RunsheetItemRow {
  return { id: 1, title: 'Welcome', order: 1, duration: 5, attributeValues: {}, ...partial };
}

const source: RunsheetItemRow[] = [
  row({
    id: 101,
    title: 'Welcome',
    duration: 5,
    anchorPreacher: 'Pastor Jo',
    detail: '<p>Invite to pray</p>',
    lighting: 'Warm',
    attributeValues: {
      ACTIVITYTITLE: 'Welcome',
      PLATFORM: 'Pastor Jo',
      HOST: 'Sam Lee',
      DESCRIPTION: '<p>Invite to pray</p>',
      LIGHTING: 'Warm',
      SONGLIST: 'Way Maker',
      SIBLINGKEY: 'abc',
    },
  }),
  row({ id: 102, title: 'Roster: Production', duration: 0, attributeValues: { ACTIVITYTITLE: 'Roster: Production' } }),
  row({
    id: 103,
    title: 'Way Maker - Key of E',
    duration: 6,
    songItemId: 77,
    attributeValues: { ACTIVITYTITLE: 'Way Maker - Key of E', SONGITEMID: '77', LIGHTING: 'Haze' },
  }),
  row({ id: 104, title: 'Gone', isDeleted: true }),
];

describe('buildTemplateCopyRows', () => {
  it('keeps activities, durations and team notes of a service, and drops people, songs and roster rows', () => {
    const rows = buildTemplateCopyRows(source, columns, 'service', 9);

    expect(rows).toHaveLength(2);
    const [welcome, music] = rows;
    expect(welcome).toEqual(
      expect.objectContaining({ id: 'tpl_0_9', isNew: true, order: 1, title: 'Welcome', duration: 5, detail: '<p>Invite to pray</p>', lighting: 'Warm', anchorPreacher: '' }),
    );
    expect(welcome.attributeValues).toEqual({
      ACTIVITYTITLE: 'Welcome',
      PLATFORM: '',
      HOST: '',
      DESCRIPTION: '<p>Invite to pray</p>',
      LIGHTING: 'Warm',
      SONGLIST: '',
      SIBLINGKEY: '',
    });
    // The song slot stays a music row with no song linked.
    expect(music).toEqual(expect.objectContaining({ order: 2, duration: 6, title: '', songItemId: 0 }));
    expect(music.attributeValues).toEqual(expect.objectContaining({ ACTIVITYTITLE: '', SONGITEMID: '', LIGHTING: 'Haze' }));
  });

  it('does not change the source rows', () => {
    const before = JSON.stringify(source);
    buildTemplateCopyRows(source, columns, 'service');
    expect(JSON.stringify(source)).toBe(before);
  });

  it('copies a template faithfully apart from roster rows and sibling keys', () => {
    const rows = buildTemplateCopyRows(source, columns, 'template', 9);
    expect(rows.map((r) => r.title)).toEqual(['Welcome', 'Way Maker - Key of E']);
    expect(rows[0].attributeValues).toEqual(expect.objectContaining({ PLATFORM: 'Pastor Jo', SONGLIST: 'Way Maker', SIBLINGKEY: '' }));
    expect(rows[1].songItemId).toBe(77);
  });
});
