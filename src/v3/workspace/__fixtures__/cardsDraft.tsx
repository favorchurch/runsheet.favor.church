import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { SaveFieldResult, ServicePlan } from '@/lib/v3/plan/types';
import type { DraftDevice } from '@/v3/draft/device/store';
import { SaveCancelProvider } from '@/v3/draft/switch';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import type { DraftHost } from '../cardsDraft/useCardsDraft';
import { FIXTURE_SONGS, fixtureActions, fixturePlan } from '../fixtures/data';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';
import type { WorkspaceActions } from '../types';

/* Runsheet 542: the workspace with the switch on, over made-up rows, with every write recorded. */

export const PERSON = { personId: 7, campus: 'Manila' };
const HISTORY = { recorded: false, reason: 'unchanged' } as const;
const SERVICES = { searchPeople: async () => [], searchSongs: async () => [] };

/** Everything stored, new rows from id 500. */
export function stored(input: SaveDraftInput): SaveDraftResult {
  return {
    status: 'saved',
    items: [
      ...input.fields.map((f) => ({ target: { kind: 'field' as const, itemId: f.itemId, field: f.field }, state: 'stored' as const })),
      ...input.newRows.map((row) => ({ target: { kind: 'row' as const, clientId: row.clientId }, state: 'stored' as const })),
      ...input.moves.map((move) => ({ target: { kind: 'move' as const, itemId: move.itemId }, state: 'stored' as const })),
      ...input.deletes.map((gone) => ({ target: { kind: 'delete' as const, itemId: gone.itemId }, state: 'stored' as const })),
    ],
    conflicts: [],
    newIds: Object.fromEntries(input.newRows.map((row, index) => [row.clientId, 500 + index])),
    changes: [],
    history: HISTORY,
  };
}

export function world({ canEdit = true, identity = false, device }: { canEdit?: boolean; identity?: boolean; device?: DraftDevice } = {}) {
  const plan: ServicePlan = fixturePlan({ canEdit });
  const actions: WorkspaceActions = fixtureActions(plan);
  const writes = [
    jest.spyOn(actions, 'addActivity'),
    jest.spyOn(actions, 'moveActivity'),
    jest.spyOn(actions, 'duplicateActivity'),
    jest.spyOn(actions, 'deleteActivity'),
    jest.spyOn(actions, 'restoreActivity'),
  ];
  const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
  const host: DraftHost = { identity: identity ? PERSON : null, device, send };
  return {
    plan,
    actions,
    fieldSave,
    send,
    host,
    /** How many requests that write have left the page. */
    requests: () => writes.reduce((total, spy) => total + spy.mock.calls.length, fieldSave.mock.calls.length + send.mock.calls.length),
  };
}

export type World = ReturnType<typeof world>;
export type ScreenProps = Partial<ServiceWorkspaceProps> & { offline?: boolean; on?: boolean };

function Workspace({ world: w, offline = false, ...props }: ScreenProps & { world: World }) {
  const [save] = useState(() => w.fieldSave);
  const editing = useActivityEditing({ plan: w.plan, save, songs: FIXTURE_SONGS, offline, services: SERVICES });
  return (
    <ServiceWorkspace
      plan={w.plan}
      title="Sunday Service"
      sub="Sun 13 Dec · Manila"
      campus="Manila"
      actions={w.plan.canEdit ? w.actions : undefined}
      offline={offline}
      {...editing}
      draft={w.host}
      {...props}
    />
  );
}

export function Screen({ world: w, on = true, ...props }: ScreenProps & { world: World }) {
  return (
    <SaveCancelProvider value={on}>
      <Workspace world={w} {...props} />
    </SaveCancelProvider>
  );
}

export const flow = () => screen.getByRole('list', { name: 'Service flow' });
export const titles = () => [...flow().querySelectorAll(':scope > li .v3-act-title')].map((el) => el.textContent);
export const rowOf = (title: string) =>
  [...flow().querySelectorAll<HTMLElement>(':scope > li')].find((li) => li.querySelector('.v3-act-title')?.textContent?.startsWith(title))!;
/** Opens the row; one already open stays open. */
export const expand = (title: string) => {
  const header = rowOf(title).querySelector<HTMLElement>('.v3-act-h')!;
  if (header.getAttribute('aria-expanded') !== 'true') fireEvent.click(header);
};
export const openEditorOn = (title: string) => {
  expand(title);
  fireEvent.click(within(rowOf(title)).getByRole('button', { name: 'Edit' }));
};
export const rowMenu = (title: string, item: string) => {
  expand(title);
  fireEvent.click(within(rowOf(title)).getByRole('button', { name: `More actions for ${title}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};
export const editor = () => document.querySelector<HTMLElement>('.v3-ed');
export const field = (name: string) => within(editor()!).getByRole('textbox', { name });
export const press = (name: string) => fireEvent.click(within(editor()!).getByRole('button', { name }));
export const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
export const bar = () => document.querySelector<HTMLElement>('.v3-wsbar')!;
