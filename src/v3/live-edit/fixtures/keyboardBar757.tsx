'use client';

/**
 * Issue 757, /dev/v3/K757-*: the Table and Cards with a draft whose every Save is kept in the page (window.__sent),
 * for tests/keyboard-bar-757. In one Table every Save fails, and one is offline. Made-up data; nothing leaves the browser.
 */
import { useMemo } from 'react';
import '@/v3/editor/editor.css';
import '@/v3/sync/sync.css';
import '@/v3/draft/ui/draft.css';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { EditingFixtureContext } from '@/v3/editor/useActivityEditing';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { ACT, FIXTURE_SONGS } from '@/v3/workspace/fixtures/data';
import { HIDE_DEV_BADGE, PERSON, answer, emptyDevice } from '@/v3/workspace/fixtures/saveCancel/screens';
import { R6Screen } from './screens';

const SERVICES = {
  services: {
    searchPeople: async () => [],
    searchSongs: async () => Object.values(FIXTURE_SONGS).flat(),
  },
};

/** What each Save asked to store, for the browser tests to read. */
function keep(input: SaveDraftInput, save: 'saved' | 'failed'): Promise<SaveDraftResult> {
  const page = window as unknown as { __sent?: SaveDraftInput[] };
  (page.__sent ??= []).push(input);
  return answer(save, input);
}

export type KeyboardBar757Scene = 'table' | 'cards' | 'failed' | 'offline';

export function KeyboardBar757Screen({ scene }: { scene: KeyboardBar757Scene }) {
  const draft = useMemo<DraftHost>(
    () => ({
      identity: PERSON,
      device: emptyDevice(),
      send: (input) => keep(input, scene === 'failed' ? 'failed' : 'saved'),
      // Cards starts with one change and no editor open, so that its Save bar is there.
      onReady:
        scene === 'cards'
          ? ({ controller }) => controller.apply({ kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value: 'MC2 and offering' })
          : undefined,
    }),
    [scene],
  );
  return (
    <EditingFixtureContext.Provider value={SERVICES}>
      <style>{HIDE_DEV_BADGE}</style>
      <R6Screen service="sun9" role="planner" clock="before" bulk={scene !== 'cards'} editing offline={scene === 'offline'} draft={draft} />
    </EditingFixtureContext.Provider>
  );
}
