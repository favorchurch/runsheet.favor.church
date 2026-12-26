'use client';

/**
 * The Cards scenes of Save and Cancel (issue 542) over the R6 fixture workspace, with the switch on. A scene
 * is put on screen by the draft itself: its changes, then a press. Nothing here calls a server.
 */
import { useMemo } from 'react';
import '@/v3/editor/editor.css';
import '@/v3/sync/sync.css';
import '@/v3/draft/ui/draft.css';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import type { DraftDevice, DraftRecord } from '@/v3/draft/device/store';
import { applyDraft, createDraft } from '@/v3/draft/model';
import { SaveCancelProvider } from '@/v3/draft/switch';
import { EditingFixtureContext } from '@/v3/editor/useActivityEditing';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';
import type { DraftHost, DraftScreen } from '../../cardsDraft/useCardsDraft';
import { ACT, fixturePlan } from '../data';

export type CardsScene =
  | 'new'
  | 'changed'
  | 'saving'
  | 'saved'
  | 'failed'
  | 'partly'
  | 'conflict'
  | 'leaving'
  | 'found'
  | 'live'
  | 'cancelled'
  | 'reorder'
  | 'readonly';

export const PERSON = { personId: 7, campus: 'Manila' };
const CHANGED_TITLE = 'MC2 and offering';
const NEW_TITLE = 'Baby dedication';
/** Lookups the fixtures have none of: enough for "Add person" and "Add song" to show. */
const SERVICES = { services: { searchPeople: async () => [], searchSongs: async () => [] } };

const NO_HISTORY = { recorded: false, reason: 'unchanged' } as const;

/** Every write a scene has asked for, for the browser tests to read: no request leaves a fixture. */
export function record(what: string) {
  const page = window as unknown as { __writes?: string[] };
  (page.__writes ??= []).push(what);
}

/** What a Save of the scene answers. */
export function answer(scene: CardsScene, input: SaveDraftInput): Promise<SaveDraftResult> {
  const fields = input.fields.map((change) => ({ kind: 'field' as const, itemId: change.itemId, field: change.field }));
  const stored = (status: 'saved' | 'partial', notStored?: string): SaveDraftResult => ({
    status,
    items: [
      ...fields.map((target) => ({ target, state: target.field === notStored ? ('not-stored' as const) : ('stored' as const) })),
      ...input.moves.map((move) => ({ target: { kind: 'move' as const, itemId: move.itemId }, state: 'stored' as const })),
    ],
    conflicts: [],
    newIds: {},
    changes: [],
    history: NO_HISTORY,
  });
  switch (scene) {
    case 'saving':
      return new Promise(() => undefined);
    case 'failed':
      return Promise.resolve({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    case 'partly':
      return Promise.resolve(stored('partial', DURATION_FIELD_KEY));
    case 'conflict':
      return Promise.resolve({
        status: 'review',
        items: [],
        conflicts: [
          {
            target: { kind: 'field', itemId: ACT.mc2, field: DURATION_FIELD_KEY },
            itemId: ACT.mc2,
            kind: 'value',
            field: DURATION_FIELD_KEY,
            yours: '4',
            theirs: '6',
            by: { personId: 2, displayName: 'Paolo Reyes', changedAt: new Date().toISOString() },
          },
        ],
        newIds: {},
        changes: [],
        history: NO_HISTORY,
      });
    default:
      return Promise.resolve(stored('saved'));
  }
}

/** MC2 with a new title and length. */
function change({ controller }: DraftScreen) {
  controller.apply({ kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value: CHANGED_TITLE });
  controller.apply({ kind: 'set', id: ACT.mc2, field: DURATION_FIELD_KEY, value: '4' });
}

/** One step after another, each once the screen has drawn the one before. */
export function play(...steps: Array<() => unknown>) {
  const [next, ...rest] = steps;
  if (!next) return;
  window.setTimeout(() => {
    next();
    play(...rest);
  }, 80);
}

const press = (label: string) => () =>
  [...document.querySelectorAll<HTMLElement>('.v3-ed button')].find((button) => button.textContent?.trim() === label || button.getAttribute('aria-label') === label)?.click();

function begin(scene: CardsScene, screen: DraftScreen) {
  const { controller } = screen;
  const open = () => screen.openEditor(ACT.mc2);
  switch (scene) {
    case 'new': {
      const id = controller.getSnapshot().draft.nextId;
      controller.apply({ kind: 'add', after: ACT.mc2, values: { [TITLE_FIELD_KEY]: NEW_TITLE, [DURATION_FIELD_KEY]: '4' } });
      return play(() => screen.openEditor(id));
    }
    case 'changed':
    case 'live':
      change(screen);
      return play(open);
    case 'saving':
    case 'failed':
    case 'partly':
    case 'conflict':
      change(screen);
      return play(open, () => void screen.save());
    case 'saved':
      change(screen);
      return play(() => void screen.save());
    case 'leaving':
      change(screen);
      return play(open, press('Close editor'));
    case 'cancelled':
      change(screen);
      return play(open, press('Cancel'));
    case 'reorder':
      return play(
        () => screen.startReorder(ACT.mc2),
        // The stamped picture's two moves, with MC2 selected and no row left focused.
        () => {
          screen.moveBy(ACT.mc1, -1);
          screen.moveBy(ACT.mc1, -1);
          screen.moveBy(ACT.teamsPrep, 1);
        },
        () => {
          (document.activeElement as HTMLElement | null)?.blur();
          document.querySelector<HTMLElement>(`[data-flip="a${ACT.mc2}"] .v3-act-h`)?.click();
        },
      );
    default:
      return undefined;
  }
}

/** A device holding the draft an earlier visit left at 9:41 this morning. */
function keptDevice(): DraftDevice {
  const plan = fixturePlan({ canEdit: true, channelId: 2300 });
  let draft = createDraft(plan);
  draft = applyDraft(plan, draft, { kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value: CHANGED_TITLE });
  draft = applyDraft(plan, draft, { kind: 'set', id: ACT.mc2, field: DURATION_FIELD_KEY, value: '4' });
  const at = new Date();
  at.setHours(9, 41, 0, 0);
  const record: DraftRecord = { version: 1, ...PERSON, channelId: plan.channelId, view: 'cards', updatedAt: at.toISOString(), draft };
  const ok = async () => ({ ok: true }) as const;
  return { load: async () => record, save: ok, remove: ok } as unknown as DraftDevice;
}

export function CardsSceneScreen({ scene }: { scene: CardsScene }) {
  const draft = useMemo<DraftHost>(
    () => ({
      identity: scene === 'found' ? PERSON : null,
      device: scene === 'found' ? keptDevice() : undefined,
      send: (input) => (record('draft'), answer(scene, input)),
      onReady: (screen) => begin(scene, screen),
    }),
    [scene],
  );
  return (
    <SaveCancelProvider value>
      <EditingFixtureContext.Provider value={SERVICES}>
        <R6Screen
          service={scene === 'live' ? 'sun9' : 'sun9b'}
          role={scene === 'readonly' ? 'volunteer' : 'planner'}
          editing={scene !== 'readonly'}
          draft={draft}
          onWrite={record}
        />
      </EditingFixtureContext.Provider>
    </SaveCancelProvider>
  );
}
