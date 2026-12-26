'use client';

/**
 * The Table scenes of Save and Cancel (issue 542) over the R6 fixture workspace. A scene is
 * put on screen by the draft itself: the stamped pictures' six changes, then a press. Nothing here calls a server.
 */
import { useMemo } from 'react';
import '@/v3/editor/editor.css';
import '@/v3/sync/sync.css';
import '@/v3/draft/ui/draft.css';
import type { DraftItemState, DraftTarget, SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import type { DraftDevice, DraftRecord } from '@/v3/draft/device/store';
import { applyDraft, createDraft, type DraftOp } from '@/v3/draft/model';
import { EditingFixtureContext } from '@/v3/editor/useActivityEditing';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';
import { detailColumnKey } from '@/v3/sync/overlay';
import type { DraftHost, DraftScreen } from '../../cardsDraft/useCardsDraft';
import { ACT, fixturePlan } from '../data';
import { blockedDevice, emptyDevice, HIDE_DEV_BADGE, named, once, PERSON, play, record } from './screens';

export type TableScene =
  | 'rest'
  | 'changed'
  | 'saving'
  | 'saved'
  | 'failed'
  | 'partly'
  | 'conflict'
  | 'review'
  | 'leaving'
  | 'found'
  | 'offline'
  | 'live'
  | 'roles'
  | 'cancelled'
  | 'readonly'
  // Not stamped: states the review of the built screens asked to see.
  | 'unkept'
  | 'deleted'
  | 'invalid';

/** All-In Huddle, the second activity: the fixtures give it no name in ACT. */
const ALL_IN = 2;
/** Lookups that answer one person and one song, so that a browser test can pick each. */
export const TABLE_SERVICES = {
  services: {
    searchPeople: async () => [{ id: 41, name: 'Nico Santos' }],
    searchSongs: async () => [{ id: '901', title: 'Open Heavens' }],
  },
};

/** The six changes of the stamped pictures: three cells, a new row, a moved one and a deleted one. */
function sixChanges(plan: Parameters<typeof createDraft>[0]): DraftOp[] {
  return [
    { kind: 'set', id: ALL_IN, field: DURATION_FIELD_KEY, value: '20' },
    { kind: 'set', id: ACT.preRoll, field: detailColumnKey(plan.columns)!, value: '<p>Handheld 2, pad under</p>' },
    { kind: 'set', id: ACT.mc1, field: DURATION_FIELD_KEY, value: '4' },
    { kind: 'add', after: ACT.mc1, values: { [TITLE_FIELD_KEY]: 'Baby dedication', [DURATION_FIELD_KEY]: '4' } },
    { kind: 'move', id: ACT.doorsOpen, after: ALL_IN },
    { kind: 'delete', id: ACT.justAMinute },
  ];
}

const change = ({ controller }: DraftScreen) => {
  for (const op of sixChanges(controller.getSnapshot().plan)) controller.apply(op);
};

/** Everything of a Save stored, but the fields `not` names. */
function stored(input: SaveDraftInput, not?: (itemId: number, field: string) => boolean): SaveDraftResult {
  const item = (target: DraftTarget, state: DraftItemState = 'stored') => ({ target, state });
  const items = [
    ...input.fields.map((c) => item({ kind: 'field', itemId: c.itemId, field: c.field }, not?.(c.itemId, c.field) ? 'not-stored' : 'stored')),
    ...input.newRows.map((row) => item({ kind: 'row', clientId: row.clientId })),
    ...input.moves.map((move) => item({ kind: 'move', itemId: move.itemId })),
    ...input.deletes.map((gone) => item({ kind: 'delete', itemId: gone.itemId })),
  ];
  return {
    status: items.every((one) => one.state === 'stored') ? 'saved' : 'partial',
    items,
    conflicts: [],
    newIds: Object.fromEntries(input.newRows.map((row, index) => [row.clientId, 500 + index])),
    changes: [],
    history: { recorded: false, reason: 'unchanged' },
  };
}

/** Today at a time of day, as the pictures have it. */
function today(hours: number, minutes: number): string {
  const at = new Date();
  at.setHours(hours, minutes, 0, 0);
  return at.toISOString();
}

/** What a Save of the scene answers. */
function answer(scene: TableScene, input: SaveDraftInput): Promise<SaveDraftResult> {
  switch (scene) {
    case 'saving':
      return new Promise(() => undefined);
    case 'failed':
      return Promise.resolve({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    case 'partly':
      return Promise.resolve(stored(input, (itemId) => itemId === ACT.mc1));
    case 'conflict':
    case 'review':
      return Promise.resolve({
        status: 'review',
        items: [],
        conflicts: [
          {
            target: { kind: 'field', itemId: ACT.mc1, field: DURATION_FIELD_KEY },
            itemId: ACT.mc1,
            kind: 'value',
            field: DURATION_FIELD_KEY,
            yours: '4',
            theirs: '6',
            by: { personId: 2, displayName: 'Paolo Reyes', changedAt: today(9, 44) },
          },
        ],
        newIds: {},
        changes: [],
        history: { recorded: false, reason: 'unchanged' },
      });
    default:
      return Promise.resolve(stored(input));
  }
}

const press = (selector: string, label: string) => () =>
  [...document.querySelectorAll<HTMLElement>(selector)].find((button) => button.textContent?.trim() === label)?.click();

function begin(scene: TableScene, screen: DraftScreen) {
  const save = () => void screen.save();
  switch (scene) {
    case 'changed':
    case 'offline':
    case 'unkept':
    case 'live':
    case 'roles':
      return change(screen);
    case 'deleted':
      change(screen);
      return once(
        () => [...document.querySelectorAll('.v3-bk-grid tr')].find((row) => row.textContent?.includes('Restore')),
        (row) => row.scrollIntoView({ block: 'center' }),
      );
    case 'invalid': {
      const { controller } = screen;
      // Two rows near the top, so that both are on screen at every size. Save goes to the first: the title.
      controller.apply({ kind: 'set', id: ALL_IN, field: TITLE_FIELD_KEY, value: '' });
      controller.apply({ kind: 'set', id: ACT.teamsPrep, field: DURATION_FIELD_KEY, value: 'abc' });
      return play(() => once(named('.v3-dbar button', /^Save$/)));
    }
    case 'saving':
    case 'saved':
    case 'failed':
    case 'partly':
    case 'review':
      change(screen);
      return play(save);
    case 'conflict':
      change(screen);
      // The pictures' grid, with Review closed.
      return play(save, press('[role="dialog"] button', 'Back'));
    case 'leaving':
      change(screen);
      return play(press('.v3-wsbar button', 'Cards'));
    case 'cancelled':
      change(screen);
      return play(press('.v3-dbar button', 'Cancel'));
    default:
      return undefined;
  }
}

/** A device holding the draft an earlier visit left in the Table at 9:41 this morning. */
function keptDevice(): DraftDevice {
  const plan = fixturePlan({ canEdit: true, channelId: 2300 });
  const draft = sixChanges(plan).reduce((held, op) => applyDraft(plan, held, op), createDraft(plan));
  const kept: DraftRecord = { version: 1, ...PERSON, channelId: plan.channelId, view: 'table', updatedAt: today(9, 41), draft };
  const ok = async () => ({ ok: true }) as const;
  return { load: async () => kept, save: ok, remove: ok } as unknown as DraftDevice;
}

export function TableSceneScreen({ scene }: { scene: TableScene }) {
  const draft = useMemo<DraftHost>(
    () => ({
      // Offline the words say whether the draft is on the device, so those two scenes have one.
      identity: scene === 'found' || scene === 'offline' || scene === 'unkept' ? PERSON : null,
      device: scene === 'found' ? keptDevice() : scene === 'offline' ? emptyDevice() : scene === 'unkept' ? blockedDevice() : undefined,
      tabs: scene === 'offline' || scene === 'unkept' ? null : undefined,
      // Held, so that a picture of it can be taken.
      savedMs: scene === 'saved' ? 3_600_000 : undefined,
      send: (input) => (record('draft'), answer(scene, input)),
      onReady: (screen) => begin(scene, screen),
    }),
    [scene],
  );
  return (
    <EditingFixtureContext.Provider value={TABLE_SERVICES}>
      <style>{HIDE_DEV_BADGE}</style>
      <R6Screen
        service={scene === 'live' ? 'sun9' : 'sun9b'}
        role={scene === 'readonly' ? 'volunteer' : 'planner'}
        editing={scene !== 'readonly'}
        bulk
        offline={scene === 'offline' || scene === 'unkept'}
        disclosures={scene === 'roles' ? ['roles'] : undefined}
        draft={draft}
        onWrite={record}
      />
    </EditingFixtureContext.Provider>
  );
}
