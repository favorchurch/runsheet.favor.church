// Prototype 542 scenes. Fixture data only, made-up names.
export type View = 'table' | 'cards';
export interface Scene {
  id: string;
  group: string;
  name: string;
  view: View;
  /** Table: what the bar shows. Cards: what the editor shows. */
  state: 'rest' | 'changed' | 'saving' | 'saved' | 'failed' | 'partly' | 'conflict' | 'review' | 'leaving' | 'found' | 'offline' | 'readonly' | 'cancelled' | 'new' | 'reorder' | 'roles';
  live?: boolean;
  /** After a click, the next scene plays by itself. */
  then?: string;
}
const t = (id: string, state: Scene['state'], name: string, extra: Partial<Scene> = {}): Scene => ({ id, group: 'Table', name, view: 'table', state, ...extra });
const c = (id: string, state: Scene['state'], name: string, extra: Partial<Scene> = {}): Scene => ({ id, group: 'Cards and the activity editor', name, view: 'cards', state, ...extra });
export const SCENES: Scene[] = [
  t('t-rest', 'rest', 'Nothing changed: no bar'),
  t('t-changed', 'changed', 'Changed: 6 changes, not stored'),
  t('t-saving', 'saving', 'Saving', { then: 't-saved' }),
  t('t-saved', 'saved', 'Saved', { then: 't-rest' }),
  t('t-failed', 'failed', 'Save failed: everything is still here'),
  t('t-partly', 'partly', 'Partly failed: 5 stored, 1 not'),
  t('t-conflict', 'conflict', 'Someone else saved a cell that is changed here'),
  t('t-review', 'review', 'Review: both versions, the person chooses'),
  t('t-leaving', 'leaving', 'Leaving with unsaved changes'),
  t('t-found', 'found', 'Draft found again on this device'),
  t('t-offline', 'offline', 'Offline: kept on this device'),
  t('t-live', 'changed', 'During a running service', { live: true }),
  t('t-roles', 'roles', 'Key roles beside a draft: stored at once'),
  t('t-cancelled', 'cancelled', 'Cancel: changes dropped, Undo for 10 seconds'),
  t('t-readonly', 'readonly', 'Read only (viewer)'),
  c('c-new', 'new', 'New activity: a draft, open'),
  c('c-changed', 'changed', 'Edit activity: changed'),
  c('c-saving', 'saving', 'Saving', { then: 'c-saved' }),
  c('c-saved', 'saved', 'Saved'),
  c('c-failed', 'failed', 'Save failed'),
  c('c-partly', 'partly', 'Partly failed: 1 of 2 fields stored'),
  c('c-conflict', 'conflict', 'Someone else saved the same field'),
  c('c-leaving', 'leaving', 'Clicking outside, Escape or Back with changes'),
  c('c-found', 'found', 'Draft found again on this device'),
  c('c-live', 'changed', 'During a running service', { live: true }),
  c('c-cancelled', 'cancelled', 'Cancel: changes dropped, Undo for 10 seconds'),
  c('c-reorder', 'reorder', 'Reordering: moves are a draft too'),
  c('c-readonly', 'readonly', 'Read only (viewer)'),
];
export const byId = (id: string) => SCENES.find((s) => s.id === id);
