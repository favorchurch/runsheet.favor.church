'use client';

/**
 * The Table of R1's scenes (runsheet 255) over the R6 fixture workspace, with its made-up rows. Nothing here calls
 * a server: a Save is noted in window.__writes and answered as not saved, or in the undo scene as stored.
 */
import { useMemo } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import '@/v3/editor/editor.css';
import '@/v3/sync/sync.css';
import '@/v3/draft/ui/draft.css';
import type { R6Options } from '@/v3/live-edit/fixtures/screens';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { HIDE_DEV_BADGE, once, record } from '@/v3/workspace/fixtures/saveCancel/screens';
import { AfterRouter } from '../sheet/AfterRouter';

/** `menu`: a runsheet of today, with the cell menu open on the row R1 converts. `undo`: the same, and a Save stores. */
export type TableScene = 'sections' | 'over' | 'viewer' | 'menu' | 'undo';

/** A section change answered as stored, as the server lists one, so a picture can step on to Undo. */
function storedAnswer({ groups }: SaveDraftInput): SaveDraftResult {
  const headings = groups.filter((group) => group.insert).map((group, index) => ({ group, id: 9000 + index }));
  return {
    status: 'saved',
    items: groups.map((group) => ({ target: { kind: 'group', groupId: group.groupId }, state: 'stored' })),
    conflicts: [],
    newIds: Object.fromEntries(headings.map(({ group, id }) => [group.groupId, id])),
    changes: [
      ...headings.map(({ id }) => ({ kind: 'made' as const, itemId: id })),
      ...groups.flatMap((group) =>
        group.fields.map(({ itemId, field, baseValue, value }) => ({
          kind: 'field' as const,
          itemId: Number(itemId),
          field,
          fieldKind: field === SECTION_FIELD_KEY ? ('section' as const) : ('duration' as const),
          before: baseValue ?? '',
          after: value,
          title: '',
        })),
      ),
    ],
    history: { recorded: false, reason: 'unconfigured' },
  };
}

const menuCell = () => [...document.querySelectorAll<HTMLTextAreaElement>('.v3-bk-grid tbody textarea')].find((box) => box.value === 'Fast Songs')?.closest('th');

export function SectionTableScreen({ scene }: { scene: TableScene }) {
  const draft = useMemo<DraftHost>(
    () => ({
      identity: null,
      tabs: null,
      send: async (input) => (record('draft'), scene === 'undo' ? storedAnswer(input) : { status: 'failed', reason: 'rock-error', error: 'This is a fixture: nothing is stored.' }),
      onReady: scene === 'menu' ? () => once(menuCell, (cell) => void cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))) : undefined,
    }),
    [scene],
  );
  const options: R6Options = {
    service: 'sun9',
    clock: 'before',
    bulk: true,
    sections: scene === 'over' ? 'over' : scene === 'menu' || scene === 'undo' ? 'before' : 'sections',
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
