import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { ACT } from '@/v3/workspace/fixtures/data';
import type { KeyboardBar757Scene } from './keyboardBar757';
import type { R6Options } from './screens';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse, and the registry
// is imported by tests that never render them.
const screens = () => import('./screens');

const screen = (options: R6Options): ComponentType =>
  dynamic(() => screens().then((m) => ({ default: () => <m.R6Screen {...options} /> })));

/**
 * Revision 6 renders (SPEC 13.10) that do not need the bulk grid, for /dev/v3/[render]. The grid
 * renders (R6-G*, D04 to D07, D10, D12, T02, T03, T05) belong to bulk edit on every width. E01 to
 * E04 are the Home, Roster and Services screens and the batch result sheet the entries start from.
 */
export const liveEditFixtures: Record<string, ComponentType> = {
  'cards-now-before': screen({ entry: 'tab', clock: 'before' }),
  'cards-now-before-end': screen({ entry: 'tab', service: 'sun9', clock: 'beforeEnd' }),
  'cards-now-end': screen({ entry: 'tab', service: 'sun9', clock: 'end' }),
  'cards-now-after-end': screen({ entry: 'tab', service: 'sun9', clock: 'after' }),
  'cards-now-empty': screen({ entry: 'tab', clock: 'before', empty: true }),
  'R6-P01': screen({ entry: 'tab' }),
  'R6-P02': screen({ entry: 'tab', top: true }),
  'R6-P03': screen({ entry: 'tab', expanded: [ACT.sermon] }),
  'R6-P04': screen({ entry: 'tab', editing: true }),
  'R6-P05': screen({ entry: 'tab', editing: true, expanded: [ACT.sermon] }),
  'R6-P06': screen({ entry: 'tab', finish: true }),
  'R6-P07': screen({ entry: 'tab', open: 'more' }),
  'R6-P08': screen({ entry: 'tab', editing: true, open: 'more' }),
  'R6-P09': screen({ entry: 'tab', open: 'picker' }),
  'R6-P10': screen({ entry: 'tab', service: 'sun11' }),
  'R6-P11': screen({ entry: 'tab', hideEarlier: true }),
  'R6-P12': screen({ entry: 'tab', role: 'volunteer' }),
  'R6-P13': screen({ role: 'volunteer', service: 'sun9', view: 'audio' }),
  'R6-P14': screen({ service: 'sun9b' }),
  'R6-P15': screen({ service: 'old6' }),
  'R6-P16': screen({ service: 'sun9', clock: 'after' }),
  'R6-P17': screen({ service: 't1' }),
  'R6-P20': screen({ entry: 'tab', role: 'brisbane', disclosures: ['roles'], top: true }),
  'R6-P21': screen({ entry: 'tab', offline: true, queue: 3 }),
  'R6-P22': screen({ entry: 'tab', offline: true, queue: 3, editing: true, finish: true }),
  'R6-P23': screen({ entry: 'tab', conflict: true, queue: 3 }),
  'R6-P24': screen({ entry: 'tab', history: true }),
  'R6-P25': screen({ entry: 'tab', editing: true, disclosures: ['roles'], top: true }),
  'R6-P26': screen({ entry: 'tab', view: 'lighting' }),
  'R6-P27': screen({ entry: 'tab', clock: 'after' }),
  'R6-P28': screen({ entry: 'tab', clock: 'before' }),
  'R6-S01': screen({ entry: 'tab' }),
  'R6-S02': screen({ entry: 'tab', editing: true }),
  'R6-T01': screen({ entry: 'tab' }),
  'R6-T04': screen({ entry: 'tab', editing: true }),
  'R6-T06': screen({ entry: 'tab' }),
  'R6-D01': screen({ entry: 'tab' }),
  'R6-D02': screen({ entry: 'tab', editing: true, expanded: [ACT.sermon] }),
  'R6-D03': screen({ entry: 'tab', editing: true, editorOpen: ACT.sermon }),
  'R6-D08': screen({ entry: 'tab', role: 'volunteer' }),
  'R6-D09': screen({ service: 'old6' }),
  'R6-D11': screen({ entry: 'tab', open: 'picker' }),
  'R6-D13': screen({ entry: 'tab', focusEdit: true }),
  'R6-D14': screen({ entry: 'tab', finish: true }),
  'R6-D15': screen({ service: 'sun9b', expanded: [ACT.mc2] }),
  'R6-E05': screen({ service: 'sun27' }),
  'R6-P18': dynamic(() => screens().then((m) => m.R6NoServiceToday)),
  'R6-P19': dynamic(() => screens().then((m) => m.R6Loading)),
};

/** Issue 757: the live Table and Cards for tests/keyboard-bar-757, loaded on demand like the rest. */
const keyboardBar = (scene: KeyboardBar757Scene): ComponentType =>
  dynamic(() => import('./keyboardBar757').then((m) => ({ default: () => <m.KeyboardBar757Screen scene={scene} /> })));

export const keyboardBarFixtures: Record<string, ComponentType> = {
  'K757-table': keyboardBar('table'),
  'K757-cards': keyboardBar('cards'),
  'K757-failed': keyboardBar('failed'),
  'K757-offline': keyboardBar('offline'),
};

/**
 * Motion renders (SPEC 14.15, renders/MG-*) for the activity swipe, quiet remote changes and the live
 * workspace. The swipe renders open a row by initial state, so they hold still for a screenshot. The
 * viewport sizes (320, landscape) come from the capture, not the fixture.
 */
export const workspaceMotionFixtures: Record<string, ComponentType> = {
  'MG-01': screen({ service: 'sun9b', swiped: { id: ACT.fastSongs, side: 'start' } }),
  'MG-02': screen({ service: 'sun9b', swiped: { id: ACT.fastSongs, side: 'end' } }),
  'MG-03': screen({ service: 'sun9b', expanded: [ACT.fastSongs], swiped: { id: ACT.fastSongs, side: 'end' }, reveal: ACT.fastSongs }),
  'MG-04': screen({ service: 'sun9b', confirmDelete: ACT.fastSongs }),
  'MG-05': screen({ service: 'sun9b', swiped: { id: ACT.fastSongs, side: 'end' }, act: 'delete' }),
  'MG-06': screen({ service: 'sun9b', swiped: { id: ACT.fastSongs, side: 'end' }, act: 'duplicate' }),
  'MG-17': dynamic(() => import('@/v3/awareness/fixtures/screens').then((m) => m.MG17RemoteChangeQuiet)),
  'MG-39': screen({ entry: 'tab' }),
  'MG-40': screen({ entry: 'tab', editing: true, swiped: { id: ACT.ministry, side: 'end' } }),
  'MG-41': screen({ entry: 'tab', hideEarlier: true }),
  'MG-42': screen({ role: 'volunteer', service: 'sun9', expanded: [ACT.ministry] }),
  'MG-47': screen({ service: 'sun9b', swiped: { id: 4, side: 'end' } }),
  'MG-48': screen({ service: 'sun9b', swiped: { id: 3, side: 'end' } }),
};

/**
 * Reordering renders (SPEC 14.5, 14.15, renders/MG-07 to MG-16, MG-18, MG-43, MG-46, MG-D1 to MG-D4). The states
 * a gesture passes through are posed: a press, a row in the air, a drop over the header. The viewport (mobile,
 * 320, 1440) and the reduced-motion setting come from the capture, except MG-43, which plays reduced itself.
 */
const MC2_UP = [{ id: ACT.mc2, from: 8, to: 7 }];
const OFFLINE_MC2 = { service: 'sun9b' as const, offline: true, queue: 1, reorder: { selected: ACT.mc2, moves: MC2_UP } };
export const reorderFixtures: Record<string, ComponentType> = {
  'MG-07': screen({ service: 'sun9b', pressing: ACT.mc1 }),
  'MG-08': screen({ service: 'sun9b', reorder: { selected: ACT.mc2 } }),
  'MG-09': screen({ service: 'sun9b', reorder: { carry: { id: ACT.mc1, to: 3, below: 53 } } }),
  'MG-10': screen({ service: 'sun9b', reorder: { carry: { id: ACT.mc1, to: 3, over: true } } }),
  'MG-11': screen({ service: 'sun9b', reorder: { selected: ACT.mc2, moves: MC2_UP } }),
  'MG-12': screen({ service: 'sun9b', view: 'audio', reorder: { selected: ACT.teamsPrep, moves: [{ id: ACT.teamsPrep, from: 2, to: 3 }] } }),
  'MG-13': screen(OFFLINE_MC2),
  'MG-14': screen({ service: 'sun9b', queue: 1, saveFail: true, reorder: { selected: ACT.mc2, moves: MC2_UP } }),
  'MG-18': screen({ service: 'sun9b', tip: true }),
  'MG-43': screen({ service: 'sun9b', motion: 'reduced', reorder: { carry: { id: ACT.mc1, to: 4, below: -5 } } }),
  'MG-46': screen({ service: 'sun9b', reorder: { selected: ACT.mc2, moves: MC2_UP } }),
  'MG-D1': screen({ service: 'sun9b', expanded: [ACT.teamsPrep], rowMenu: ACT.teamsPrep }),
  'MG-D2': screen({ service: 'sun9b', reorder: { selected: ACT.mc2, moves: MC2_UP } }),
  'MG-D3': screen({ service: 'sun9b', reorder: { carry: { id: ACT.mc2, to: 7, below: -50 } } }),
  'MG-D4': screen({ service: 'sun9b', open: 'more' }),
  // MG-15 and MG-16 play a remote change landing under the reordering state: they live with change awareness.
  'MG-15': dynamic(() => import('@/v3/awareness/fixtures/screens').then((m) => m.MG15RemoteHeldWhileReordering)),
  'MG-16': dynamic(() => import('@/v3/awareness/fixtures/screens').then((m) => m.MG16RemoteAppliedAfterDone)),
};
