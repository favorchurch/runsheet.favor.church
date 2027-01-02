'use client';

/**
 * Keeps the other service's editor (runsheet 542) above everything Compare can take off the screen, such as on a
 * dropped connection. One at a time, keyed by its channel, and loaded on first use.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { ServicePlan } from '@/lib/v3/plan/types';
import type { ServiceActionsApi } from '@/v3/actions/types';
import type { CompareSet } from '@/v3/actions/useCompareSet';
import type { AwarenessClient } from '@/v3/awareness/types';
import type { DraftDevice } from '@/v3/draft/device/store';
import type { EditorServices } from '@/v3/editor/types';
import type { OfflineIdentity } from '@/v3/offline/types';
import { columnName, comparedActivity, type EditOther } from './shared';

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
  /** The one Save, with the columns of the service being saved. */
  send: (input: SaveDraftInput, columns: ServicePlan['columns']) => Promise<SaveDraftResult>;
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
}

export interface OtherEditorSlot {
  editOther: EditOther;
  /** This service's own editor opened: only one is on screen. */
  close: () => void;
}

export function OtherEditorMount({ compare, children, ...deps }: OtherEditorDeps & { compare: CompareSet | undefined; children: (other: OtherEditorSlot) => ReactNode }) {
  const [request, setRequest] = useState<OtherEditorRequest | null>(null);
  const handle = useRef<OtherEditorHandle | null>(null);
  const latest = useRef(compare);
  latest.current = compare;
  const seq = useRef(0);
  // Stable: the editor's closing effects run when it closes, not at every render.
  const onDone = useCallback((done: OtherEditorRequest) => setRequest((current) => (current?.seq === done.seq ? null : current)), []);
  /** Runs `action` at once, or after the open editor has asked about its changes. */
  const after = (action: () => void) => (handle.current ? handle.current.leaveFor(action) : action());

  const editOther: EditOther = (channelId, activityId) => {
    const slot = compare?.slots.find((one) => one.service.channelId === channelId);
    // Rights are the compared plan's own.
    if (!compare || slot?.status !== 'ready' || !slot.plan.canEdit || !slot.plan.activities.some((row) => row.id === activityId)) return null;
    const self = compare.slots.find((one) => one.service.channelId === compare.self.channelId)?.service ?? compare.self;
    return (opener, leave) => {
      const table = opener?.closest<HTMLElement>('.v3-cmp-xs') ?? null;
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

  /**
   * The links of Compare's activities never leave this editor behind: the workspace asks about it as it follows
   * one. Asked by the link itself, a Save could draw the link anew and turn the click into a page load.
   */
  const opensHere = (href: string) => {
    const named = comparedActivity(href);
    return named !== null && Boolean(latest.current?.slots.some((slot) => slot.service.channelId === named.channelId));
  };

  return (
    <>
      {children({ editOther, close: () => after(() => setRequest(null)) })}
      {request ? (
        <Suspense fallback={null}>
          <OtherEditor
            key={request.plan.channelId}
            {...deps}
            request={request}
            handle={handle}
            opensHere={opensHere}
            onPlan={(plan) => latest.current?.update?.(plan)}
            onDone={onDone}
          />
        </Suspense>
      ) : null}
    </>
  );
}
