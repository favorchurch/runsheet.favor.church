'use client';

import { useEffect } from 'react';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';

/**
 * The Bulk edit cell scenes of issue 351 (R7: Grid, Selected cell, Text editor, Duration, Baseline) for
 * /dev/v3/R7-<scene>. The sunday plan on Sun 20 Dec: the third activity, "All Teams Prep, Doors Open", is the
 * one the scenes select (Detail) or open (Detail, Duration). Baseline is the table with nothing selected: the
 * footprint every other scene must keep (column widths, row heights, header row).
 */
export type R7Scene = 'grid' | 'selected-cell' | 'text-editor' | 'duration' | 'baseline';

const SCENE_COLUMN: Partial<Record<R7Scene, string>> = {
  'selected-cell': 'DESCRIPTION',
  'text-editor': 'DESCRIPTION',
  duration: 'DURATION',
};
const SCENE_ROW = 2;

interface CellSteps {
  /** The cell's row in the table (0 is the first activity). */
  row: number;
  /** The column's field key. */
  column: string;
  /** Open it (F2) after selecting it. */
  open: boolean;
}

/** Selects a cell the way a person does (focus it), then opens it with F2 when the steps say so. */
function useCellSteps(steps: CellSteps | undefined) {
  useEffect(() => {
    if (!steps) return;
    let tries = 0;
    let timer = 0;
    const play = () => {
      const columns = [...document.querySelectorAll('.v3-bk-grid thead th')].map((th) => th.getAttribute('data-key'));
      const row = document.querySelectorAll('.v3-bk-grid tbody tr:not(.v3-bk-now)')[steps.row];
      const cell = row?.children[columns.indexOf(steps.column)] as HTMLElement | undefined;
      if (!cell) {
        if (++tries < 40) timer = window.setTimeout(play, 100);
        return;
      }
      cell.focus();
      if (!steps.open) return;
      cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    };
    timer = window.setTimeout(play, 300);
    return () => window.clearTimeout(timer);
  }, [steps]);
}

const STEPS: Partial<Record<R7Scene, CellSteps>> = Object.fromEntries(
  Object.entries(SCENE_COLUMN).map(([scene, column]) => [scene, { row: SCENE_ROW, column: column!, open: scene !== 'selected-cell' }]),
);

export function R7Screen({ scene }: { scene: R7Scene }) {
  useCellSteps(STEPS[scene]);
  return <R6Screen service="sun9b" bulk />;
}
