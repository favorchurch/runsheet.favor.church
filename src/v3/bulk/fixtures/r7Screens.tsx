'use client';

import { useEffect, useMemo } from 'react';
import type { EditorServices } from '@/v3/editor/types';
import { EditingFixtureContext, type EditingFixture } from '@/v3/editor/useActivityEditing';
import { PEOPLE_SCENES, seedPeople, type PeopleScene } from './peopleScenes';
import { R6Screen, type R6Options } from '@/v3/live-edit/fixtures/screens';

/**
 * The Bulk edit scenes of issue 351 (R7) for /dev/v3/R7-<scene>: Grid, Selected cell, Text editor, Duration and
 * Baseline (cell selection and editing), then Table undo redo, Text colour, Highlight and Live service (the
 * workspace bar's tools). The sunday plan on Sun 20 Dec: the third activity, "All Teams Prep, Doors Open", is the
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
  | 'people-offline';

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
};

/** What each scene renders: the service, and whether it is the running one. */
const SCREEN: Partial<Record<R7Scene, R6Options>> = {
  'live-service': { service: 'sun9', editing: true, bulk: true },
};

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
  const fixture = useMemo<EditingFixture | undefined>(() => (people ? { services: { searchPeople: searchWith(SEARCH_MODE[people]) }, seed: seedPeople } : undefined), [people]);
  useCellSteps(STEPS[scene]);
  useOpenPeople(people !== undefined);
  return (
    <EditingFixtureContext.Provider value={fixture}>
      <R6Screen {...(SCREEN[scene] ?? { service: 'sun9b', bulk: true, ...(scene === 'people-offline' ? { offline: true } : {}) })} />
    </EditingFixtureContext.Provider>
  );
}
