import { act, fireEvent, within } from '@testing-library/react';
import { useMemo } from 'react';
import type { CampusClock } from '@/lib/runsheetLiveProgress';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { SaveFieldResult, ServicePlan } from '@/lib/v3/plan/types';
import type { EditorServices } from '@/v3/editor/types';
import { useActivityEditing, type UseActivityEditingOptions } from '@/v3/editor/useActivityEditing';
import { serviceWindow, type ServiceSchedule } from '@/v3/live-edit/lifecycle';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { stored } from '@/v3/workspace/__fixtures__/cardsDraft';
import type { DraftDevice } from '@/v3/draft/device/store';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { TeamViewId } from '@/v3/workspace/model';
import type { WorkspaceActions } from '@/v3/workspace/types';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';

const HISTORY = { recorded: false, reason: 'unconfigured' as const };
export const ok = async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY });
export const never = () => new Promise<SaveFieldResult>(() => undefined);
export const failed = async (): Promise<SaveFieldResult> => ({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });

/** Everything stored, with what changed listed as the server lists it: Undo in Cards steps back from that. */
export function storedChanges(input: SaveDraftInput): SaveDraftResult {
  const all = stored(input) as Extract<SaveDraftResult, { items: unknown }>;
  return {
    ...all,
    changes: [
      ...input.fields.map((f) => ({ kind: 'field' as const, itemId: f.itemId, field: f.field, fieldKind: 'richText' as const, before: f.baseValue ?? '', after: f.value, title: '' })),
      ...input.newRows.map((row) => ({ kind: 'made' as const, itemId: all.newIds[row.clientId] })),
    ],
  };
}

/** The draft's Save, recorded: everything it carries is stored. */
export const draftSend = () => jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedChanges(input));
/** A Save that stores nothing: every item comes back as not stored. */
export const notStored = () =>
  jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => {
    const all = stored(input) as Extract<SaveDraftResult, { items: unknown }>;
    return { ...all, status: 'partial', items: all.items.map((item) => ({ ...item, state: 'not-stored' as const })), newIds: {} };
  });
/** The bar under the table, and the press of its Save with the wait for the answer. */
export const saveBar = () => document.querySelector<HTMLElement>('.v3-dbar')!;
export const barText = () => document.querySelector('.v3-dbar-msg')?.textContent ?? '';
export async function pressSave() {
  await act(async () => {
    fireEvent.click(within(saveBar()).getByRole('button', { name: 'Save' }));
  });
}
/** Every cell the Saves carried, as { itemId, field, value, baseValue }. */
export const sentCells = (send: jest.Mock) => send.mock.calls.flatMap(([input]) => (input as SaveDraftInput).fields);

const TODAY = '2026-12-13';
export const MANILA: ServiceSchedule = { dateKey: TODAY, timeZone: 'Asia/Manila', campusName: 'Manila' };
export const UPCOMING: ServiceSchedule = { ...MANILA, dateKey: '2026-12-20' };
/** 9:47 AM Manila on Sunday 13 December 2026: the 9:00 AM service is running. */
export const DURING: CampusClock = { dateKey: TODAY, minutes: 9 * 60 + 47 };

/** A device that takes every write and holds nothing from before: offline, the words then say the draft is kept. */
export const keepingDevice = () => ({ load: async () => null, save: async () => ({ ok: true }), remove: async () => ({ ok: true }) }) as unknown as DraftDevice;

export interface HarnessProps {
  /** A device for the draft; without one it is kept nowhere. */
  device?: DraftDevice;
  save?: UseActivityEditingOptions['save'];
  initial?: UseActivityEditingOptions['initial'];
  offline?: boolean;
  /** A dated service on the fixture clock; without it the service has no live marks. */
  schedule?: ServiceSchedule;
  /** The campus clock; defaults to 9:47 AM during the fixture service. */
  clock?: CampusClock;
  editing?: boolean;
  view?: TeamViewId;
  /** The plan as Rock returns it (a reload with other activities). Defaults to the fixture plan. */
  plan?: ServicePlan;
  /** Rock lookups, as the real route binds them (People search). */
  services?: EditorServices;
  /** The structural actions; defaults to the in-memory fixture actions over `plan`. */
  actions?: WorkspaceActions;
  /** Songs per activity, as the route loads them. */
  songs?: UseActivityEditingOptions['songs'];
  /** The one Save of the draft. Defaults to a server that stores everything. */
  send?: DraftHost['send'];
}

/** The workspace with the real editing engine and grid, optionally on a running service. */
const FIXTURE = fixturePlan({ canEdit: true });

export function Harness({ save = ok, initial = { layout: 'bulk' }, offline = false, schedule, editing, view, plan = FIXTURE, clock = DURING, services, actions: given, songs, send, device }: HarnessProps) {
  // No other tabs, and no device copy unless the test brings one: the draft lives in the page.
  const draft = useMemo<DraftHost>(
    () => ({ identity: device ? { personId: 7, campus: 'Manila' } : null, device, tabs: null, send: send ?? (async (input) => storedChanges(input)) }),
    [send, device],
  );
  const fixture = useMemo(() => fixtureActions(plan), [plan]);
  const actions = given ?? fixture;
  const engine = useActivityEditing({ plan, save, initial, offline, debounceMs: 10, services, songs });
  const live = useLiveService({
    serviceId: plan.channelId,
    canEdit: true,
    schedule: schedule ?? MANILA,
    window: serviceWindow(plan.activities, plan.serviceStartMinutes),
    clock,
    frozenClock: true,
    initialEditing: editing,
  });
  return (
    <ServiceWorkspace
      plan={plan}
      title="Sunday Service"
      sub="Sun 13 Dec"
      actions={actions}
      offline={offline}
      initial={{ view }}
      {...engine}
      live={schedule ? live : undefined}
      draft={draft}
    />
  );
}

/** matchMedia answering by kind of query: touch keyboard, reduced motion; everything else false. */
export function mockMedia({ touch = false, reduce = false }: { touch?: boolean; reduce?: boolean } = {}) {
  window.matchMedia = ((query: string) => ({
    matches: /pointer: coarse|max-width: 899px/.test(query) ? touch : /prefers-reduced-motion/.test(query) ? reduce : false,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  })) as never;
}

export function clearMedia() {
  delete (window as { matchMedia?: unknown }).matchMedia;
}
