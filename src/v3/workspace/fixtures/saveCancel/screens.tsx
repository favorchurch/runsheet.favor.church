'use client';

/**
 * The Cards scenes of Save and Cancel (issue 542) over the R6 fixture workspace. A scene
 * is put on screen by the draft itself: its changes, then a press. Nothing here calls a server.
 */
import { useMemo } from 'react';
import '@/v3/editor/editor.css';
import '@/v3/sync/sync.css';
import '@/v3/draft/ui/draft.css';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { DraftDevice, type DraftRecord } from '@/v3/draft/device/store';
import { applyDraft, createDraft } from '@/v3/draft/model';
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
  | 'readonly'
  // Not stamped: states the review of the built screens asked to see.
  | 'unkept'
  | 'invalid'
  | 'compare'
  | 'compare-leaving'
  // Runsheet 542: the editor over Compare, opened from the other service's column and from this one's.
  | 'compare-other'
  | 'compare-own';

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

/** A button or link by what it says, its label first. */
export const named = (selector: string, name: RegExp) => () =>
  [...document.querySelectorAll<HTMLElement>(selector)].find((el) => name.test(el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''));

/** Acts on what `find` gives, once the screen has it. */
export function once(find: () => Element | null | undefined, act: (el: HTMLElement) => void = (el) => el.click(), tries = 100) {
  const el = find();
  if (el) return act(el as HTMLElement);
  if (tries > 0) window.setTimeout(() => once(find, act, tries - 1), 80);
}

/** The dev server's own badge floats over the page and would cover a control in a picture. */
export const HIDE_DEV_BADGE = 'nextjs-portal { display: none !important; }';

/** A device that keeps what it is given and holds nothing from before. */
export function emptyDevice(): DraftDevice {
  const ok = async () => ({ ok: true }) as const;
  return { load: async () => null, save: ok, remove: ok } as unknown as DraftDevice;
}

/** A browser that gives the page no storage. */
export const blockedDevice = () => new DraftDevice(null);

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
    case 'unkept':
      change(screen);
      return play(open);
    case 'invalid':
      controller.apply({ kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value: '' });
      controller.apply({ kind: 'set', id: ACT.mc2, field: DURATION_FIELD_KEY, value: 'abc' });
      return play(open, () => once(named('.v3-ed button', /^Save$/)));
    case 'compare':
    case 'compare-leaving':
      // The 9 AM column's own MC2 opens its editor over the compare.
      return once(named('button', /^Compare with /), (toggle) => {
        toggle.click();
        once(named('a', /, open MC2 in 9/), (link) => {
          link.click();
          once(
            () => document.querySelector('.v3-ed-b:not([inert])'),
            () => {
              change(screen);
              // A step later, once the editor reads the change as unsaved.
              if (scene === 'compare-leaving') play(() => once(named('.v3-ed button', /^Close editor$/)));
            },
          );
        });
      });
    case 'compare-other':
    case 'compare-own': {
      const service = scene === 'compare-own' ? '9' : '11';
      // Once the app router has marked the entry: the editor pushes its own (see useOpenOnceRouted).
      return once(
        () => (window.history.state?.__NA ? document.body : null),
        () =>
          once(named('button', /^Compare with /), (toggle) => {
            toggle.click();
            once(named('a', new RegExp(`, open MC2 in ${service}`)), (link) => link.click());
          }),
      );
    }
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
  const compared = scene.startsWith('compare');
  const draft = useMemo<DraftHost>(
    () => ({
      identity: scene === 'found' || scene === 'unkept' ? PERSON : null,
      device: scene === 'found' ? keptDevice() : scene === 'unkept' ? blockedDevice() : undefined,
      tabs: scene === 'unkept' ? null : undefined,
      send: (input) => (record('draft'), answer(scene, input)),
      onReady: (screen) => begin(scene, screen),
    }),
    [scene],
  );
  return (
    <EditingFixtureContext.Provider value={SERVICES}>
      <style>{HIDE_DEV_BADGE}</style>
      <R6Screen
        // Compare needs a day with other services, which the 9 AM one of 13 December has.
        service={scene === 'live' || compared ? 'sun9' : 'sun9b'}
        role={scene === 'readonly' ? 'volunteer' : 'planner'}
        editing={scene !== 'readonly'}
        compare={compared}
        offline={scene === 'unkept'}
        draft={draft}
        onWrite={record}
      />
    </EditingFixtureContext.Provider>
  );
}
