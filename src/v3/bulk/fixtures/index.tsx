import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { blockFixtures } from '@/v3/bulk/block/s671BlockIndex';
import type { R6Options } from '@/v3/live-edit/fixtures/screens';
import type { R7Scene } from './r7Screens';
import { s671PhoneFixtures } from '@/v3/bulk/words/s671PhoneIndex';
import { s671WordsFixtures } from '@/v3/bulk/words/s671WordsIndex';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screens = () => import('@/v3/live-edit/fixtures/screens');

const screen = (options: R6Options): ComponentType =>
  dynamic(() => screens().then((m) => ({ default: () => <m.R6Screen {...options} /> })));

const r7 = (scene: R7Scene): ComponentType => dynamic(() => import('./r7Screens').then((m) => ({ default: () => <m.R7Screen scene={scene} /> })));

/** The running Sunday 9:00 AM service on the Runsheet tab, editing on, in Bulk edit. */
const live = (options: R6Options = {}): R6Options => ({ entry: 'tab', editing: true, bulk: true, ...options });
const END = Number.MAX_SAFE_INTEGER;

/**
 * Revision 6 grid renders (SPEC 13.10, renders/R6-G*, and the D and T renders that show the grid)
 * for /dev/v3/[render], with the steps of the prototype's shot list. The simulated keyboard in the
 * references is a test aid, not design: these show the cell bar where the keyboard would start.
 */
export const bulkFixtures: Record<string, ComponentType> = {
  'R6-G01': screen({ service: 'sun9b', bulk: true }),
  'R6-G02': screen(live()),
  'R6-G03': screen(live({ grid: { scroll: [430, 0] } })),
  'R6-G04': screen(live({ grid: { scroll: [END, END] } })),
  'R6-G05': screen(live({ grid: { focus: { itemId: 6, field: 'LIGHTING' } } })),
  'R6-G06': screen(live({ grid: { focus: { itemId: 9, field: 'DURATION' } } })),
  'R6-G07': screen(live({ grid: { focus: { itemId: 7, field: 'DESCRIPTION' }, type: 'Welcome, invite for prayer, mention Grow Class.' } })),
  'R6-G08': screen(
    live({
      grid: {
        focus: { itemId: 12, field: 'DESCRIPTION' },
        type: "Band returns quietly at the preacher's cue. Prayer team to the front, two per aisle. Hosts hold the doors until the altar call ends. If the response is large, extend by one song and tell Broadcast to stay on the wide shot.",
      },
    }),
  ),
  'R6-G09': screen(live({ view: 'audio' })),
  'R6-G10': screen(live({ view: 'platform' })),
  'R6-G11': screen(live({ open: 'view' })),
  'R6-G12': screen({ service: 'sun9', editing: true, bulk: true, offline: true, queue: 3, grid: { scroll: [1010, 560] } }),
  'R6-G13': screen(live({ saveFail: true, grid: { focus: { itemId: 3, field: 'DESCRIPTION' }, type: 'Final checks. Hosts to stations. Ushers at doors.' } })),
  'R6-G14': screen(live({ grid: { scroll: [0, 640] } })),
  'R6-G15': screen(live({ grid: { hint: true } })),
  'R6-G16': screen({ service: 'sun9b', bulk: true, grid: { add: true } }),
  'R6-G17': screen(live()),
  'R6-G18': screen(live({ grid: { focus: { itemId: 6, field: 'MAININSTRUMENT' } } })),
  'R6-G19': screen(live()),
  'R6-G20': screen(live({ grid: { focus: { itemId: 6, field: 'LIGHTING' } } })),
  'R6-T02': screen(live({ view: 'screens' })),
  'R6-T03': screen(live({ grid: { focus: { itemId: 8, field: 'LED WALL' } } })),
  'R6-T05': screen(live()),
  'R6-D04': screen(live({ grid: { scroll: [0, 300] } })),
  'R6-D05': screen(live({ view: 'lighting' })),
  'R6-D06': screen(live({ grid: { focus: { itemId: 6, field: 'LED WALL' } } })),
  'R6-D07': screen({ service: 'sun9b', bulk: true }),
  'R6-D10': screen({ service: 't1', bulk: true }),
  'R6-D12': screen(live({ saveFail: true, grid: { focus: { itemId: 3, field: 'DESCRIPTION' }, type: 'Final checks. Hosts to stations. Ushers at doors.' } })),
  // Issue 351 (R7): selecting and editing a cell, and the bar's tools. /dev/v3/R7-<scene>.
  'R7-grid': r7('grid'),
  'R7-selected-cell': r7('selected-cell'),
  'R7-text-editor': r7('text-editor'),
  'R7-duration': r7('duration'),
  'R7-baseline': r7('baseline'),
  // Issue 351 (R7): the workspace bar's tools and the table's undo and redo.
  'R7-table-undo-redo': r7('table-undo-redo'),
  'R7-text-colour': r7('text-colour'),
  'R7-highlight': r7('highlight'),
  'R7-live-service': r7('live-service'),
  // Issue 351 (R7): People editing in a cell (P1 to P5).
  'R7-people-editor': r7('people-editor'),
  'R7-people-loading': r7('people-loading'),
  'R7-people-no-results': r7('people-no-results'),
  'R7-people-error': r7('people-error'),
  'R7-people-offline': r7('people-offline'),
  // Issue 351 (R7): the cell menu, the clipboard and the row actions (M1 to M7, R1).
  'R7-cell-menu': r7('cell-menu'),
  'R7-row-actions': r7('row-actions'),
  'R7-delete-confirm': r7('delete-confirm'),
  'R7-drag-reorder': r7('drag-reorder'),
  // Issue 351 (R7): zoom and the Activity pin (Z1 to Z6).
  'R7-200-zoom': r7('200-zoom'),
  'R7-200-zoom-unpinned': r7('200-zoom-unpinned'),
  'R7-fit-whole-table': r7('fit-whole-table'),
  'R7-zoomed-out': r7('zoomed-out'),
  // Issue 351 (R7): songs, links, viewer and save states (R2, R3, S1 to S3).
  'R7-song-search': r7('song-search'),
  'R7-attach-link': r7('attach-link'),
  'R7-link-chip': r7('link-chip'),
  'R7-viewer': r7('viewer'),
  'R7-empty-table': r7('empty-table'),
  'R7-long-content': r7('long-content'),
  'R7-saving': r7('saving'),
  'R7-failed-save': r7('failed-save'),
  'R7-conflict': r7('conflict'),
  // Issue 671: a block of cells, and the tools for the selected words, /dev/v3/S671-*.
  ...blockFixtures,
  // Each landing lists its scenes in its own index file.
  ...s671PhoneFixtures,
  ...s671WordsFixtures,
};
