'use client';

import { useEffect, useMemo } from 'react';
import { embedCellUrl } from '@/lib/richText';
import { TITLE_FIELD_KEY, type PlanActivity } from '@/lib/v3/plan/types';
import type { EditorServices } from '@/v3/editor/types';
import { EditingFixtureContext, type EditingFixture } from '@/v3/editor/useActivityEditing';
import { ACT } from '@/v3/workspace/fixtures/data';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { WHEEL_CAP, WHEEL_RATE } from '../zoom/zoomModel';
import { PEOPLE_SCENES, seedPeople, type PeopleScene } from './peopleScenes';
import { R6Screen, type R6Options } from '@/v3/live-edit/fixtures/screens';

/**
 * The Bulk edit scenes of issue 351 (R7) for /dev/v3/R7-<scene>: Grid, Selected cell, Text editor, Duration and
 * Baseline (cell selection and editing), then Table undo redo, Text colour, Highlight and Live service (the
 * workspace bar's tools), the People scenes, then Cell menu, Row actions, Delete confirm and Drag reorder (the cell menu
 * and the row actions), then 200% zoom, 200% zoom unpinned, Fit whole table and Zoomed out (the zoom and the Activity pin).
 * The sunday plan on Sun 20 Dec: the third activity, "All Teams Prep, Doors Open", is the
 * one the scenes select (Detail) or open (Detail, Duration). Baseline is the table with nothing selected: the
 * footprint every other scene must keep (column widths, row heights, header row). Live service is the running
 * 9:00 AM service of Sun 13 Dec, with the co-editors in the bar.
 */
export type R7Scene =
  | 'grid'
  | 'selected-cell'
  | 'text-editor'
  | 'duration'
  | 'baseline'
  | 'table-undo-redo'
  | 'text-colour'
  | 'highlight'
  | 'live-service'
  | 'people-editor'
  | 'people-loading'
  | 'people-no-results'
  | 'people-error'
  | 'people-offline'
  | 'cell-menu'
  | 'row-actions'
  | 'delete-confirm'
  | 'drag-reorder'
  | '200-zoom'
  | '200-zoom-unpinned'
  | 'fit-whole-table'
  | 'zoomed-out'
  | 'song-search'
  | 'attach-link'
  | 'link-chip'
  | 'viewer'
  | 'empty-table'
  | 'long-content'
  | 'saving'
  | 'failed-save'
  | 'conflict';

const SCENE_ROW = 2;
/** The text the Table undo redo scene has written into the cell, so Undo has something to take back. */
export const UNDO_SCENE_TEXT = 'Host enters from stage left.';

interface CellSteps {
  /** The cell's row in the table (0 is the first activity). */
  row: number;
  /** The column's field key. */
  column: string;
  /** Open it (F2) after selecting it. */
  open: boolean;
  /** Replace what the open text cell holds with this, then close it: one step for Undo to take back. */
  replace?: string;
  /** Press this button of the workspace bar once the text cell is open. */
  tool?: string;
  /** Open the cell menu with a right-click on the cell. */
  menu?: boolean;
  /** Then press the delete entry in the menu, which asks. */
  remove?: boolean;
  /** Then press Add song / Change song in the menu. */
  song?: boolean;
  /** Lift the row by its grip and hold it over this row. */
  dragTo?: number;
}

/** A pointer event as a mouse sends it, at a point of the screen. */
const pointer = (type: string, x: number, y: number) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, clientX: x, clientY: y });

/** Lifts a row by its grip and holds it over another, as a person dragging does. */
function holdOver(cell: HTMLElement, target: number) {
  const grip = cell.querySelector<HTMLElement>('.v3-bk-grip');
  const over = document.querySelectorAll<HTMLElement>('.v3-bk-grid tbody tr[data-row]')[target];
  if (!grip || !over) return;
  const from = grip.getBoundingClientRect();
  const to = over.getBoundingClientRect();
  grip.dispatchEvent(pointer('pointerdown', from.left + from.width / 2, from.top + from.height / 2));
  grip.dispatchEvent(pointer('pointermove', from.left + from.width / 2, to.top + to.height / 2));
}

/** What the zoom scenes do: the table's scale (or the whole table's fit), whether Activity's pin is turned off, and Activity's width scrolled past. */
export interface ZoomSteps {
  scale: number | 'fit';
  unpin?: boolean;
  scrolled?: boolean;
}

export const ZOOM_STEPS: Partial<Record<R7Scene, ZoomSteps>> = {
  '200-zoom': { scale: 2, scrolled: true },
  '200-zoom-unpinned': { scale: 2, unpin: true, scrolled: true },
  'fit-whole-table': { scale: 'fit' },
  'zoomed-out': { scale: 0.8, scrolled: true },
};

/** Ctrl+scroll steps that take the table from 100% to a scale: what a person's pinch or Ctrl+scroll sends. */
export function wheelSteps(scale: number | 'fit'): number[] {
  // Anything past the smallest scale stops at it: enough steps to get there from any size.
  if (scale === 'fit') return Array(30).fill(WHEEL_CAP);
  const steps: number[] = [];
  for (let left = -Math.log(scale) / WHEEL_RATE; Math.abs(left) > 1e-6; ) {
    const step = Math.max(-WHEEL_CAP, Math.min(WHEEL_CAP, left));
    steps.push(step);
    left -= step;
  }
  return steps;
}

/** Zooms the table with Ctrl+scroll over its top left, as a person does, and turns Activity's pin off with its toggle when the scene says so. */
function useZoomSteps(steps: ZoomSteps | undefined) {
  useEffect(() => {
    if (!steps) return;
    let tries = 0;
    let timer = 0;
    const play = () => {
      const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
      const head = document.querySelector<HTMLElement>('.v3-bk-grid thead th');
      if (!wrap || !head) {
        if (++tries < 80) timer = window.setTimeout(play, 50);
        return;
      }
      const at = wrap.getBoundingClientRect();
      for (const deltaY of wheelSteps(steps.scale)) {
        wrap.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY, clientX: at.left, clientY: at.top }));
      }
      if (steps.unpin) document.querySelector<HTMLElement>('.v3-bk-pin')?.click();
      // Past Activity: the columns beside it, and Activity itself only where it is pinned.
      if (steps.scrolled) timer = window.setTimeout(() => (wrap.scrollLeft = head.getBoundingClientRect().width), 50);
    };
    timer = window.setTimeout(play, 150);
    return () => window.clearTimeout(timer);
  }, [steps]);
}

/** The editor of the open text cell. */
const openEditor = () => (document.querySelector('.v3-bk-grid [contenteditable="true"]') as unknown as { editor?: { chain: () => { focus: () => { selectAll: () => { insertContent: (text: string) => { run: () => void } } } } } } | null)?.editor;

/** Selects a cell the way a person does (focus it), then opens it with F2 when the steps say so. */
function useCellSteps(steps: CellSteps | undefined) {
  useEffect(() => {
    if (!steps) return;
    let tries = 0;
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };
    const finish = () => {
      const editor = openEditor();
      if (!editor) {
        if (++tries < 80) later(finish, 50);
        return;
      }
      // The cell saves its tidied content as it opens: what is typed waits for that, as a person's does.
      later(() => {
        if (steps.replace !== undefined) {
          openEditor()?.chain().focus().selectAll().insertContent(steps.replace).run();
          later(() => document.querySelector('.v3-bk-grid [contenteditable="true"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), 50);
        }
        if (steps.tool) document.querySelector<HTMLElement>('.v3-wsbar [aria-label="' + steps.tool + '"]')?.click();
      }, 200);
    };
    const play = () => {
      const columns = [...document.querySelectorAll('.v3-bk-grid thead th')].map((th) => th.getAttribute('data-key'));
      const row = document.querySelectorAll('.v3-bk-grid tbody tr:not(.v3-bk-now)')[steps.row];
      const cell = row?.children[columns.indexOf(steps.column)] as HTMLElement | undefined;
      if (!cell) {
        if (++tries < 80) later(play, 50);
        return;
      }
      if (steps.menu) {
        const at = cell.getBoundingClientRect();
        cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: at.left + 12, clientY: at.top + 12 }));
        if (steps.remove) later(() => document.querySelector<HTMLElement>('.v3-bk-menu .v3-bk-mi-bad')?.click(), 100);
        if (steps.song) {
          later(() => {
            [...document.querySelectorAll<HTMLElement>('.v3-bk-menu .v3-bk-mi')]
              .find((button) => /^(Add|Change) song$/.test(button.textContent?.trim() ?? ''))
              ?.click();
          }, 100);
        }
      }
      if (steps.dragTo !== undefined) {
        const target = steps.dragTo;
        later(() => holdOver(cell, target), 100);
      }
      if (steps.menu || steps.dragTo !== undefined) return;
      cell.focus();
      if (!steps.open) return;
      cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
      if (steps.column !== 'DURATION') {
        tries = 0;
        later(finish, 50);
      }
    };
    later(play, 100);
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [steps]);
}

const STEPS: Partial<Record<R7Scene, CellSteps>> = {
  'selected-cell': { row: SCENE_ROW, column: 'DESCRIPTION', open: false },
  'text-editor': { row: SCENE_ROW, column: 'DESCRIPTION', open: true },
  duration: { row: SCENE_ROW, column: 'DURATION', open: true },
  'table-undo-redo': { row: SCENE_ROW, column: 'DESCRIPTION', open: true, replace: UNDO_SCENE_TEXT },
  'text-colour': { row: SCENE_ROW, column: 'DESCRIPTION', open: true, tool: 'Text colour' },
  highlight: { row: SCENE_ROW, column: 'DESCRIPTION', open: true, tool: 'Highlight' },
  'live-service': { row: SCENE_ROW, column: 'DESCRIPTION', open: false },
  // Issue 351 M1 to M7 and R1: the menu of a text cell, the menu of the Activity cell, Delete's question, a row held over the fifth.
  'cell-menu': { row: SCENE_ROW, column: 'DESCRIPTION', open: false, menu: true },
  'row-actions': { row: SCENE_ROW, column: TITLE_FIELD_KEY, open: false, menu: true },
  'delete-confirm': { row: SCENE_ROW, column: TITLE_FIELD_KEY, open: false, menu: true, remove: true },
  'drag-reorder': { row: SCENE_ROW, column: TITLE_FIELD_KEY, open: false, dragTo: SCENE_ROW + 2 },
  // Issue 351 R2, R3, S1 to S3: songs, links, long content and save states.
  'song-search': { row: SCENE_ROW, column: TITLE_FIELD_KEY, open: false, menu: true, song: true },
  'attach-link': { row: SCENE_ROW, column: 'DESCRIPTION', open: true, tool: 'Attach link' },
  'link-chip': { row: SCENE_ROW, column: 'DESCRIPTION', open: false },
  'long-content': { row: SCENE_ROW, column: 'DESCRIPTION', open: true },
  'failed-save': { row: SCENE_ROW, column: 'DESCRIPTION', open: false },
  conflict: { row: SCENE_ROW, column: 'DESCRIPTION', open: false },
};

/** What each scene renders: the service, and whether it is the running one. */
const SCREEN: Partial<Record<R7Scene, R6Options>> = {
  'live-service': { service: 'sun9', editing: true, bulk: true },
  viewer: { service: 'sun9b', role: 'volunteer', bulk: true },
  'empty-table': { service: 'sun9b', empty: true, bulk: true },
  'failed-save': { service: 'sun9b', bulk: true, saveFail: true },
  conflict: { service: 'sun9b', bulk: true, conflict: true },
};

const SONGS: readonly WorkspaceSong[] = [
  { id: 1, title: 'Morning Mercies', key: 'G' },
  { id: 2, title: 'Higher Than the Hills', key: 'A' },
  { id: 3, title: 'Alive in Us', key: 'B' },
  { id: 4, title: 'Steadfast', key: 'D' },
];

const LONG_DETAIL = Array(10).fill('Confirm the next cue with the stage manager.').join(' ');

function seedDetail(rows: PlanActivity[], itemId: number, detail: string): PlanActivity[] {
  return rows.map((row) => (row.id === itemId ? { ...row, detail, fields: { ...row.fields, DESCRIPTION: detail } } : row));
}

const searchSongs: NonNullable<EditorServices['searchSongs']> = async (query) => {
  const q = query.trim().toLowerCase();
  return q ? SONGS.filter((song) => song.title.toLowerCase().includes(q)) : [...SONGS];
};

const neverSave: NonNullable<EditingFixture['save']> = () => new Promise(() => undefined);
const SAVE_SCENE_EDITS = [{ itemId: ACT.teamsPrep, field: 'DESCRIPTION', value: '<p>Final checks. Hosts to stations.</p>', loaded: '' }];

const PEOPLE = ['Mara Santos', 'Paolo Reyes', 'Carlo Mendoza', 'Hannah Lim', 'Liza Ramos', 'Migs Fernandez', 'Ana Lopez', 'Ptr. Noel Aquino'];

/** How Rock answers a search in each People scene. */
type SearchMode = 'ok' | 'loading' | 'none' | 'error';
const SEARCH_MODE: Record<PeopleScene, SearchMode> = {
  'people-editor': 'ok',
  'people-loading': 'loading',
  'people-no-results': 'none',
  'people-error': 'error',
  'people-offline': 'ok',
};

function searchWith(how: SearchMode): NonNullable<EditorServices['searchPeople']> {
  return async (query) => {
    if (how === 'loading') return new Promise(() => undefined);
    if (how === 'error') throw new Error('Rock did not answer.');
    if (how === 'none') return [];
    return PEOPLE.filter((name) => name.toLowerCase().includes(query.toLowerCase())).map((name, index) => ({ id: index + 1, name }));
  };
}

/** Opens the first activity's People cell with F2, as a person does: the picker comes up with its search open. */
function useOpenPeople(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let tries = 0;
    let timer = 0;
    const play = () => {
      const columns = [...document.querySelectorAll('.v3-bk-grid thead th')].map((th) => th.getAttribute('data-key'));
      const cell = document.querySelector('.v3-bk-grid tbody tr:not(.v3-bk-now)')?.children[columns.indexOf('PEOPLE')] as HTMLElement | undefined;
      if (!cell) {
        if (++tries < 80) timer = window.setTimeout(play, 50);
        return;
      }
      cell.focus();
      cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    };
    timer = window.setTimeout(play, 150);
    return () => window.clearTimeout(timer);
  }, [enabled]);
}

export function R7Screen({ scene }: { scene: R7Scene }) {
  const people = (PEOPLE_SCENES as readonly string[]).includes(scene) ? (scene as PeopleScene) : undefined;
  const fixture = useMemo<EditingFixture | undefined>(() => {
    if (people) return { services: { searchPeople: searchWith(SEARCH_MODE[people]), searchSongs }, seed: seedPeople };
    if (scene === 'song-search') return { services: { searchSongs } };
    if (scene === 'link-chip') {
      return {
        services: { searchSongs },
        seed: (rows) => seedDetail(rows, ACT.teamsPrep, embedCellUrl('<p>Final checks. Hosts to stations.</p>', 'https://example.org')),
      };
    }
    if (scene === 'long-content') {
      return { services: { searchSongs }, seed: (rows) => seedDetail(rows, ACT.teamsPrep, '<p>' + LONG_DETAIL + '</p>') };
    }
    if (scene === 'saving') return { services: { searchSongs }, save: neverSave, edits: SAVE_SCENE_EDITS };
    if (scene === 'failed-save' || scene === 'conflict') return { services: { searchSongs }, edits: SAVE_SCENE_EDITS };
    // The design's Grid answers a People search too (its checks add a person from Rock), so every other scene does.
    return { services: { searchPeople: searchWith('ok'), searchSongs } };
  }, [people, scene]);
  useCellSteps(STEPS[scene]);
  useZoomSteps(ZOOM_STEPS[scene]);
  useOpenPeople(people !== undefined);
  return (
    <EditingFixtureContext.Provider value={fixture}>
      <R6Screen {...(SCREEN[scene] ?? { service: 'sun9b', bulk: true, ...(scene === 'people-offline' ? { offline: true } : {}) })} />
    </EditingFixtureContext.Provider>
  );
}
