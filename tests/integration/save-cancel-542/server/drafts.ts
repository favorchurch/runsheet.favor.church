/** Drafts with every kind of change in them. All data is made up. */
import type { SaveDraftInput } from '@/lib/v3/plan/draft/types';
import { COUNTDOWN, EXTRAS, FAST_SONGS, JOY, MEDLEY, MESSAGE, SLOW_ONE, SLOW_SONGS, edit, removal } from './world';

export function activityDraft(): Partial<SaveDraftInput> {
  return {
    fields: [edit(COUNTDOWN, 'DURATION', '3.283333333333333'), edit(COUNTDOWN, 'AUDIO', '<p>Mics on</p>')],
    newRows: [
      { clientId: 'n1', afterItemId: COUNTDOWN, title: 'Welcome', durationMinutes: 4.5, attributeValues: { PLATFORM: 'Jo Leader' } },
      { clientId: 'n2', afterItemId: 'g1', title: 'Prayer', durationMinutes: 3 },
    ],
    groups: [
      {
        groupId: 'g1',
        fields: [{ itemId: SLOW_ONE, field: 'DURATION', baseValue: '12', value: '10' }],
        insert: { beforeItemId: null, afterItemId: EXTRAS, title: 'Response', section: { kind: 'none' } },
      },
    ],
    moves: [{ itemId: JOY, afterItemId: SLOW_ONE }],
    deletes: [removal(MESSAGE)],
  };
}

/** Title and person cells, rows moved up past others, a removed heading and a group on a new row. */
export function reorderDraft(): Partial<SaveDraftInput> {
  return {
    fields: [edit(JOY, 'ACTIVITYTITLE', '<p>The <strong>Joy</strong></p>'), edit(MEDLEY, 'PLATFORM', 'Sam Singer'), edit(MEDLEY, 'SONGITEMID', '555')],
    newRows: [{ clientId: 'n1', afterItemId: null, title: 'Doors', durationMinutes: 2 }],
    groups: [
      { groupId: 'g1', fields: [{ itemId: 'n1', field: 'DURATION', baseValue: '2', value: '6.25' }], remove: removal(SLOW_SONGS) },
      { groupId: 'g2', fields: [{ itemId: FAST_SONGS, field: 'SECTION', baseValue: 'end:75', value: 'end:90' }] },
    ],
    moves: [
      { itemId: MESSAGE, afterItemId: 'n1' },
      { itemId: EXTRAS, afterItemId: MESSAGE },
      { itemId: COUNTDOWN, afterItemId: SLOW_ONE },
    ],
    deletes: [],
  };
}
