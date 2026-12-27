'use client';

/**
 * The Table of R1's scenes (runsheet 255) over the R6 fixture workspace, with its made-up rows. Nothing here calls
 * a server: a Save is noted in window.__writes and answered as not saved.
 */
import { useMemo } from 'react';
import '@/v3/editor/editor.css';
import '@/v3/sync/sync.css';
import '@/v3/draft/ui/draft.css';
import type { R6Options } from '@/v3/live-edit/fixtures/screens';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { HIDE_DEV_BADGE, once, record } from '@/v3/workspace/fixtures/saveCancel/screens';
import { AfterRouter } from '../sheet/AfterRouter';

/** `menu`: a runsheet of today, with the cell menu open on the row R1 converts. */
export type TableScene = 'sections' | 'over' | 'viewer' | 'menu';

const menuCell = () => [...document.querySelectorAll<HTMLTextAreaElement>('.v3-bk-grid tbody textarea')].find((box) => box.value === 'Fast Songs')?.closest('th');

export function SectionTableScreen({ scene }: { scene: TableScene }) {
  const draft = useMemo<DraftHost>(
    () => ({
      identity: null,
      tabs: null,
      send: async () => (record('draft'), { status: 'failed', reason: 'rock-error', error: 'This is a fixture: nothing is stored.' }),
      onReady: scene === 'menu' ? () => once(menuCell, (cell) => void cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))) : undefined,
    }),
    [scene],
  );
  const options: R6Options = {
    service: 'sun9',
    clock: 'before',
    bulk: true,
    sections: scene === 'over' ? 'over' : scene === 'menu' ? 'before' : 'sections',
    sectionsOn: true,
    ...(scene === 'viewer' ? { role: 'volunteer', editing: false } : {}),
    draft,
    onWrite: record,
  };
  return (
    <>
      <style>{HIDE_DEV_BADGE}</style>
      <AfterRouter options={options} />
    </>
  );
}
