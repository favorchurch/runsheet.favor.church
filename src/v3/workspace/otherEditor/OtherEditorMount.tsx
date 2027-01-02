'use client';

/**
 * The other service's editor (runsheet 542). The route mounts it beside the workspace, so it stays when Compare
 * leaves the screen, such as on a dropped connection. One at a time, keyed by its channel, and loaded on first use.
 */
import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentProps, type ComponentType, type Ref } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { ServicePlan } from '@/lib/v3/plan/types';
import type { ServiceActionsApi } from '@/v3/actions/types';
import type { CompareSet } from '@/v3/actions/useCompareSet';
import type { AwarenessClient } from '@/v3/awareness/types';
import type { DraftDevice } from '@/v3/draft/device/store';
import type { EditorServices } from '@/v3/editor/types';
import type { OfflineIdentity } from '@/v3/offline/types';
import { columnName, type EditOther } from './shared';

/**
 * In place of an editor that could not be loaded (a dropped connection, a new release): the tap goes to the
 * service's page, and the next one loads afresh.
 */
function NotLoaded({ request, onDone }: { request: OtherEditorRequest; onDone: (request: OtherEditorRequest) => void }) {
  useEffect(() => {
    OtherEditor = loaded();
    onDone(request);
    request.leave();
    // Once: this stands in for one tap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/** React keeps a failed load for good, so a failure is answered instead of thrown, and the next one asks again. */
const loaded = () => lazy<ComponentType<ComponentProps<typeof import('./OtherEditor').default>>>(() => import('./OtherEditor').catch(() => ({ default: NotLoaded })));
let OtherEditor = loaded();

/** What the route (or a fixture) gives the other service's editor. */
export interface OtherEditorDeps {
  /** Whose draft the device keeps; null keeps none. */
  identity: OfflineIdentity | null;
  services?: EditorServices;
  api: Pick<ServiceActionsApi, 'loadPlan' | 'loadSong'>;
  client: AwarenessClient;
  /** The one Save, with the columns of the service being saved; the server's when unset. */
  send?: (input: SaveDraftInput, columns: ServicePlan['columns']) => Promise<SaveDraftResult>;
  device?: DraftDevice;
  /** This service is running: the editor moves as calmly as the rest of the screen. */
  running?: boolean;
  /** Its draft is open or on its way. */
  onDraftChange?: (open: boolean) => void;
}

/** One tap on another service's activity. */
export interface OtherEditorRequest {
  seq: number;
  plan: ServicePlan;
  activityId: number;
  /** The service as Compare's column names it. */
  name: string;
  /** The tapped control, and where the page and the table stood: Close comes back to them. */
  opener: HTMLElement | null;
  place: { y: number; table: HTMLElement | null; left: number };
  /** Goes to the service's page instead. */
  leave: () => void;
}

export interface OtherEditorHandle {
  /** Runs `action` once the open editor's own changes are answered for. */
  leaveFor: (action: () => void) => void;
  /** A tap still waits for its editor to open. */
  pending: () => boolean;
}

/** What the route asks of the editor as the person moves about the workspace. */
export interface OtherEditorControls {
  editOther: EditOther;
  /** This service's own editor opened: only one is on screen. */
  close: () => void;
}

export function OtherEditorMount({ controls, ...deps }: OtherEditorDeps & { controls: Ref<OtherEditorControls> }) {
  const [request, setRequest] = useState<OtherEditorRequest | null>(null);
  const handle = useRef<OtherEditorHandle | null>(null);
  /** How the compare set of the last tap takes a plan as it now is. */
  const update = useRef<CompareSet['update']>(undefined);
  const seq = useRef(0);
  // Stable: the editor's closing effects run when it closes, not at every render.
  const onDone = useCallback((done: OtherEditorRequest) => setRequest((current) => (current?.seq === done.seq ? null : current)), []);
  const onPlan = useCallback((plan: ServicePlan) => update.current?.(plan), []);
  /** Runs `action` at once, or after the open editor has asked about its changes. */
  const after = (action: () => void) => (handle.current ? handle.current.leaveFor(action) : action());

  const editOther: EditOther = (compare, channelId, activityId, control) => {
    const slot = channelId === compare.self.channelId ? undefined : compare.slots.find((one) => one.service.channelId === channelId);
    // Rights are the compared plan's own.
    if (activityId === undefined || slot?.status !== 'ready' || !slot.plan.canEdit || !slot.plan.activities.some((row) => row.id === activityId)) {
      // The latest tap wins: an editor still being loaded is not opened over where it leads.
      if (!handle.current || handle.current.pending()) setRequest(null);
      return null;
    }
    const self = compare.slots.find((one) => one.service.channelId === compare.self.channelId)?.service ?? compare.self;
    const opener = document.querySelector<HTMLElement>(`[data-cmp-return="${control}"]`);
    // The link's address is another page's, which the shell would fade this one out for. Marked as the tap is
    // told: a question about an open editor can come before the editor opens.
    opener?.setAttribute('data-stays-on-page', '');
    return (leave) => {
      const table = opener?.closest<HTMLElement>('.v3-cmp-xs') ?? null;
      update.current = compare.update;
      seq.current += 1;
      const next: OtherEditorRequest = {
        seq: seq.current,
        plan: slot.plan,
        activityId,
        name: columnName(slot, self),
        opener,
        place: { y: window.scrollY, table, left: table?.scrollLeft ?? 0 },
        leave,
      };
      // Another activity of the same service is asked about by the editor itself, as it switches.
      if (request?.plan.channelId === channelId) setRequest(next);
      else after(() => setRequest(next));
    };
  };
  useImperativeHandle(controls, () => ({ editOther, close: () => after(() => setRequest(null)) }));

  return request ? (
    <Suspense fallback={null}>
      <OtherEditor key={request.plan.channelId} {...deps} request={request} handle={handle} onPlan={onPlan} onDone={onDone} />
    </Suspense>
  ) : null;
}
