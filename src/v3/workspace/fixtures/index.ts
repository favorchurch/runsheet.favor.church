import dynamic from 'next/dynamic';
import { createElement, type ComponentType } from 'react';
import { a346Fixtures } from './a346Index';
import { globalRundownFixtures } from './globalIndex';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse, and the registry
// is imported by tests that never render them.
const screens = () => import('./screens');
const globalScreens = () => import('./global');

const r307 = (toggles: boolean): ComponentType => dynamic(() => import('./r307').then((m) => ({ default: () => createElement(m.R307Screen, { toggles }) })));

/** Service workspace renders (SPEC section 9) for /dev/v3/[render]. */
export const workspaceFixtures: Record<string, ComponentType> = {
  M14: dynamic(() => screens().then((m) => m.M14Timeline)),
  M15: dynamic(() => screens().then((m) => m.M15ActivityExpanded)),
  M16: dynamic(() => screens().then((m) => m.M16ViewPopover)),
  M17: dynamic(() => screens().then((m) => m.M17ViewLighting)),
  M18: dynamic(() => screens().then((m) => m.M18RolesLinked)),
  M19: dynamic(() => screens().then((m) => m.M19RolesNotLinked)),
  M20: dynamic(() => screens().then((m) => m.M20RolesUnavailable)),
  M23: dynamic(() => screens().then((m) => m.M23MoreMenu)),
  M33: dynamic(() => screens().then((m) => m.M33Loading)),
  M34: dynamic(() => screens().then((m) => m.M34EmptyRunsheet)),
  M36: dynamic(() => screens().then((m) => m.M36NoAccess)),
  M39: dynamic(() => screens().then((m) => m.M39DeleteActivity)),
  D05: dynamic(() => screens().then((m) => m.D05Timeline)),
  D13: dynamic(() => screens().then((m) => m.D13ViewOnlyBroadcast)),
  T03: dynamic(() => screens().then((m) => m.M14Timeline)),
  S02: dynamic(() => screens().then((m) => m.M14Timeline)),
  // Issue 555: unsaved changes of someone who lost edit access.
  'S555-lost-changes': dynamic(() => screens().then((m) => m.S555LostChanges)),
  'S251-read': dynamic(() => import('@/v3/live-edit/fixtures/screens').then((m) => ({ default: () => createElement(m.R6Screen, { service: 'sun9b', clock: 'before', editing: true, songKeys: true, top: true }) }))),
  'S251-edit': dynamic(() => import('@/v3/live-edit/fixtures/screens').then((m) => ({ default: () => createElement(m.R6Screen, { service: 'sun9b', clock: 'before', editing: true, songKeys: true, songKeysEdit: true, expanded: [6, 8], top: true }) }))),
  // A volunteer reading the same songs: a name opens the song's details, in Cards and in the Table.
  'S251-viewer': dynamic(() => import('@/v3/live-edit/fixtures/screens').then((m) => ({ default: () => createElement(m.R6Screen, { service: 'sun9b', clock: 'before', role: 'volunteer', songKeys: true, songKeysEdit: true, expanded: [6, 8], top: true }) }))),
  'S251-editor': dynamic(() => import('@/v3/live-edit/fixtures/screens').then((m) => ({ default: () => createElement(m.R6Screen, { service: 'sun9b', clock: 'before', editing: true, songKeys: true, expanded: [6], editorOpen: 6, reveal: 6 }) }))),
  'S251-table': dynamic(() => import('@/v3/live-edit/fixtures/screens').then((m) => ({ default: () => createElement(m.R6Screen, { service: 'sun9b', clock: 'before', editing: true, songKeys: true, bulk: true }) }))),
  // Issue 422: the Global Timeline with unlinked key roles.
  'R422-global-timeline': dynamic(() => globalScreens().then((m) => m.R422GlobalTimeline)),
  // Issue 346: the Aa text sheet renders, A346-<stamped render id>.
  ...a346Fixtures,
  // Issue 286 Global rundown renders, G286-<id>.
  ...globalRundownFixtures,
  // Issue 307: Undo and Redo in the Timeline, alone and with the compare toggles.
  'R307-timeline': r307(false),
  'R307-timeline-toggles': r307(true),
};
