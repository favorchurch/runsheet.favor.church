'use client';

import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { createPortal } from 'react-dom';
import { type PlanActionFailure, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import { BulkGrid } from '@/v3/bulk/BulkGrid';
import { legacyChanges } from '@/v3/draft/legacy';
import { ActivityEditor } from '@/v3/editor/ActivityEditor';
import type { EditorServices } from '@/v3/editor/types';
import { useShownSongs } from '@/v3/editor/useActivityEditing';
import { rowMarks, summarize, type FieldEntry, type FieldSaveTransport, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { applyLocalEdits, detailColumnKey, isLocalValueCurrent } from '@/v3/sync/overlay';
import { SyncChip } from '@/v3/sync/SyncChip';
import { useFieldSync } from '@/v3/sync/useFieldSync';
import { saveUnsaved, siteStorage, unsavedFrom, unsavedKey } from '@/v3/sync/unsavedStore';
import type { MenuItem, RowSyncState } from '@/v3/ui';
import { ServiceWorkspace, type ServiceWorkspaceProps, type WorkspaceLayout } from '@/v3/workspace/ServiceWorkspace';
import type { WorkspaceActions, WorkspaceSong } from '@/v3/workspace/types';
import { useOnline } from '@/v3/workspace/useOnline';
import { CopyStampContext } from './copyStamp';
import { whenDeviceClaimed } from './OfflineSupport';
import type { OfflineTransport, PrepareValue } from './reconcile';
import { getOfflineStore, toCachedServicePlan, type OfflineStore } from './store';
import { OfflineStrip } from './Strips';
import { formatClockTime } from './time';
import type { CachedServicePlan, OfflineIdentity } from './types';
import { layoutFor } from '@/v3/service-day/place';

const CACHE_PAUSE_MS = 1_000;

/** Server bindings: the field save and the structural writes, and the older offline batch, which no screen sends now. */
export interface OfflineServer extends OfflineTransport {
  saveField: FieldSaveTransport;
  actions: WorkspaceActions;
  /** Sanitises a value before it leaves the browser (rich text). */
  prepare?: PrepareValue;
}

export interface OfflineWorkspaceProps
  extends Pick<
    ServiceWorkspaceProps,
    | 'title'
    | 'time'
    | 'sub'
    | 'campus'
    | 'backHref'
    | 'changes'
    | 'roleOptions'
    | 'onChangeRole'
    | 'initial'
    // T22 (A16): the real route composes this workspace with T21's edit visit and T12's awareness.
    | 'entry'
    | 'live'
    | 'date'
    | 'globalTime'
    | 'onPickService'
    | 'picked'
    | 'presence'
    | 'headerTools'
    | 'flash'
    | 'editing'
    | 'onEditingChange'
    | 'compare'
    | 'editOther'
    | 'focusActivityId'
    | 'navigate'
    // Issue 670: switching between the services of the day.
    | 'serviceHref'
    | 'preload'
    // Runsheet 542: Save and Cancel.
    | 'draft'
    | 'onDraftChange'
    // Issue 543: the prep start, and the campus's date.
    | 'prep'
    | 'today'
  > {
  plan: ServicePlan | CachedServicePlan;
  songs?: Readonly<Record<number, readonly WorkspaceSong[]>>;
  identity: OfflineIdentity;
  server: OfflineServer;
  /** When the plan was last confirmed by the server. Defaults to the plan's loadedAt. */
  confirmedAt?: string;
  /** Forces the connection state (fixtures). Defaults to the browser's. */
  offline?: boolean;
  /** The device store; defaults to IndexedDB. */
  store?: OfflineStore | Promise<OfflineStore>;
  /** Keep a copy of this plan for reading offline. False when the plan itself came from the device. */
  cachePlan?: boolean;
  services?: EditorServices;
  /** Today's services on the campus, for the Runsheet tab's title picker (ServiceWorkspace's `services`). */
  todayServices?: ServiceWorkspaceProps['services'];
  /** Set to a function that sends a step of Undo that has not left yet (before the page moves on). */
  flushRef?: MutableRefObject<(() => void) | undefined>;
  moreItems?: MenuItem[];
  debounceMs?: number;
  initialEditingId?: number;
}

/** Header menu entries that need a connection (SPEC: export, history, service delete). */
const NEEDS_CONNECTION = /^(pdf|export|history|delete|compare|copy|duplicate)/i;

/** Marks the menu entries that cannot work offline as disabled, saying why. */
export function offlineMenuItems(items: MenuItem[] | undefined, offline: boolean): MenuItem[] | undefined {
  if (!items || !offline) return items;
  return items.map((item) =>
    NEEDS_CONNECTION.test(item.id)
      ? {
          ...item,
          disabled: true,
          onSelect: undefined,
          label: (
            <>
              {item.label}
              <span className="v3-off-menu-why"> · Needs a connection</span>
            </>
          ),
        }
      : item,
  );
}

/**
 * The plan with every value the server already confirmed in this session laid in as the stored
 * value, plus unsent values' bases: what an offline copy may treat as last confirmed.
 */
function confirmedPlan(plan: CachedServicePlan, snapshot: FieldSyncSnapshot): CachedServicePlan {
  if (snapshot.entries.size === 0) return plan;
  const detailKey = detailColumnKey(plan.columns);
  const confirmed = new Map<string, FieldEntry>();
  for (const entry of snapshot.entries.values()) {
    const activity = plan.activities.find((a) => a.id === entry.itemId);
    if (activity && isLocalValueCurrent(entry, activity, detailKey) && entry.base !== null) {
      confirmed.set(entry.key, { ...entry, value: entry.base, state: 'local' });
    }
  }
  if (confirmed.size === 0) return plan;
  const shown = applyLocalEdits(plan.activities, { entries: confirmed, lastSavedAt: null, online: false }, plan);
  const activities = shown.map((activity) => {
    const fields = { ...activity.fields };
    for (const entry of confirmed.values()) if (entry.itemId === activity.id) fields[entry.field] = entry.value;
    return { ...activity, fields };
  });
  return { ...plan, activities };
}

function needsConnection(what: string): Promise<PlanActionFailure> {
  return Promise.resolve({
    status: 'failed',
    reason: 'rejected',
    error: `${what} needs a connection.`,
  });
}

/**
 * The service workspace with offline reading (SPEC "Offline and reconciliation", M10): it keeps a copy of the
 * last confirmed plan on the device (never preacher notes) and says when there is no connection.
 *
 * Editing works on the workspace's draft (runsheet 542), which is kept on the device and sent only by Save, so
 * offline it simply goes on. What the earlier version had kept on this device is offered once, with that draft.
 * Offline, what is stored at once (Undo, a delete in Cards, key roles) says it needs a connection.
 */
export function OfflineWorkspace(props: OfflineWorkspaceProps) {
  const { plan, identity, server } = props;
  const channelId = plan.channelId;
  const browserOnline = useOnline();
  const online = props.offline === undefined ? browserOnline : !props.offline;

  // ---- device store -------------------------------------------------------------------------
  const storeSource = props.store;
  const personId = identity.personId;
  const storePromise = useMemo(() => Promise.resolve(storeSource ?? getOfflineStore()), [storeSource]);

  const identityRef = useRef(identity);
  identityRef.current = identity;

  const { draft: host } = props;
  const legacy = useMemo(() => legacyChanges(() => storePromise), [storePromise]);
  const draftHost = useMemo(() => (host ? { ...host, legacy: host.legacy ?? legacy } : host), [host, legacy]);

  // A step of Undo in Cards is stored at once, through the field save.
  const { sync: liveSync, snapshot: liveSnapshot } = useFieldSync({ save: server.saveField, online, debounceMs: props.debounceMs });

  const cachedPlan = useMemo(() => toCachedServicePlan(plan), [plan]);
  const basePlan = useMemo(() => confirmedPlan(cachedPlan, liveSnapshot), [cachedPlan, liveSnapshot]);

  // ---- offline reading copy -------------------------------------------------------------------
  const confirmedAt = useMemo(() => {
    const loadedAt = props.confirmedAt ?? plan.loadedAt;
    const saved = liveSnapshot.lastSavedAt;
    return saved !== null && saved > Date.parse(loadedAt) ? new Date(saved).toISOString() : loadedAt;
  }, [props.confirmedAt, plan.loadedAt, liveSnapshot.lastSavedAt]);

  const cachePlan = props.cachePlan ?? true;
  const stamp = useContext(CopyStampContext);
  const { title, time, sub, songs: baseSongs, globalTime } = props;
  // The first copy is written at once; later ones (each confirmed save) wait a moment.
  const cachedOnce = useRef(false);
  useEffect(() => {
    if (!cachePlan || !online) return;
    const timer = window.setTimeout(
      () => {
        cachedOnce.current = true;
        void storePromise
          .then(async (store) => {
            // It never claims the device (OfflineSupport does), so a tab left open cannot take it back after a
            // sign-out, or from the next person. A first save waits for this load's claim.
            if ((await store.currentPersonId()) !== personId) await whenDeviceClaimed(personId);
            await store.savePlan(identityRef.current, {
              channelId,
              plan: basePlan,
              title,
              time,
              sub,
              songs: Object.fromEntries(Object.entries(baseSongs ?? {}).map(([id, list]) => [id, [...list]])),
              confirmedAt,
              stamp,
              globalTime,
            });
          })
          .catch(() => undefined);
      },
      cachedOnce.current ? CACHE_PAUSE_MS : 0,
    );
    return () => window.clearTimeout(timer);
  }, [cachePlan, online, storePromise, personId, channelId, basePlan, title, time, sub, baseSongs, confirmedAt, stamp, globalTime]);

  // ---- workspace props -------------------------------------------------------------------------
  const rowsRef = useRef<readonly PlanActivity[]>(plan.activities);
  const { serviceStartMinutes, columns } = plan;
  const overlay = useMemo(
    () => (rows: PlanActivity[]) => applyLocalEdits(rows, liveSnapshot, { serviceStartMinutes, columns }),
    [liveSnapshot, serviceStartMinutes, columns],
  );
  const { songs, onSongPicked, onRows } = useShownSongs(plan, baseSongs, liveSnapshot);
  const onRowsChange = useMemo(
    () => (rows: readonly PlanActivity[]) => {
      rowsRef.current = rows;
      onRows(rows);
      liveSync.retain(new Set(rows.map((row) => row.id)));
    },
    [liveSync, onRows],
  );
  const rowSync = useMemo<Record<number, RowSyncState>>(() => rowMarks(liveSnapshot), [liveSnapshot]);

  const offlineActions = useMemo<WorkspaceActions>(
    () => ({
      addActivity: () => needsConnection('Adding activities'),
      duplicateActivity: () => needsConnection('Duplicating activities'),
      deleteActivity: () => needsConnection('Deleting activities'),
      restoreActivity: () => needsConnection('Undo'),
      moveActivity: () => needsConnection('Undo'),
      refresh: () => undefined,
    }),
    [],
  );

  const [layout, setLayout] = useState<WorkspaceLayout>(() => layoutFor(channelId));

  // The editor and grid styles load with the editing feature, as in the live editor.
  useEffect(() => {
    import('@/v3/editor/styles').catch(() => undefined);
    import('./styles').catch(() => undefined);
  }, []);

  // A step of Undo that is not confirmed is kept in this browser; the draft dialog offers it on a later visit.
  // Nothing is cleared that this visit did not write: older texts are the draft's to take over.
  const restoreKey = unsavedKey(personId, channelId);
  const keptLive = useRef(false);
  useEffect(() => {
    const unconfirmed = unsavedFrom(liveSnapshot);
    if (unconfirmed.length === 0 && !keptLive.current) return;
    keptLive.current = unconfirmed.length > 0;
    saveUnsaved(siteStorage(), restoreKey, unconfirmed);
  }, [liveSnapshot, restoreKey]);

  // Read after mount so the server render and first paint agree (the viewer's clock).
  const [savedLabel, setSavedLabel] = useState<string>();
  useEffect(() => setSavedLabel(formatClockTime(confirmedAt) || undefined), [confirmedAt]);
  const chip = <SyncChip summary={summarize(liveSnapshot)} savedAt={savedLabel} onRetry={() => liveSync.retry()} />;

  // The strip sits inside the service header, under its bar, as the design shows. In the Table view the header
  // scrolls away, so the grid has a place for it under the header that stays at the top (issue 520, S1).
  const rootRef = useRef<HTMLDivElement>(null);
  const [stripHost, setStripHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // The header is remounted when the workspace switches between empty, timeline and bulk.
    const find = () => setStripHost(root.querySelector<HTMLElement>('.v3-bk-strip') ?? root.querySelector<HTMLElement>('.v3-ws-top'));
    find();
    const observer = new MutationObserver(find);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  // An editor is told by the chip, the bar and the draft dialog (issue 542, H5).
  const strip = !online && !plan.canEdit ? <OfflineStrip confirmedAt={confirmedAt} extra="Team views still work." /> : null;

  if (props.flushRef) props.flushRef.current = () => liveSync.flush();
  const editingProps: Partial<ServiceWorkspaceProps> = plan.canEdit
    ? {
        sync: chip,
        rowSync,
        overlay,
        onRowsChange,
        fieldSync: liveSync,
        songs,
        // Bulk edit on every width (SPEC 13.5); the switch is in the workspace bar.
        layout,
        onLayoutChange: setLayout,
        flushSaves: () => liveSync.flush(),
        initialEditingId: props.initialEditingId,
        renderEditor: (activity, close) => (
          <ActivityEditor activity={activity} plan={plan} services={props.services} onSongPicked={onSongPicked} onClose={close} />
        ),
        renderBulk: (rows, controls) => (
          <BulkGrid
            rows={rows}
            plan={plan}
            readOnly={controls.readOnly}
            searchPeople={props.services?.searchPeople}
            searchSongs={props.services?.searchSongs}
            onSongPicked={onSongPicked}
            songs={songs}
          />
        ),
        // Offline, what is stored at once says it needs a connection.
        actions: online ? server.actions : offlineActions,
      }
    : {
        // View-only people get the same Timeline / Table switch, the table read-only (#305); songs still show (issue 351 S3).
        layout,
        onLayoutChange: setLayout,
        renderBulk: (rows) => <BulkGrid rows={rows} plan={plan} songs={baseSongs} readOnly />,
      };

  return (
    <div className="v3-off-ws" ref={rootRef}>
      <ServiceWorkspace
        plan={plan}
        title={props.title}
        time={props.time}
        sub={props.sub}
        campus={props.campus}
        backHref={props.backHref}
        changes={props.changes}
        roleOptions={props.roleOptions}
        onChangeRole={online ? props.onChangeRole : undefined}
        moreItems={offlineMenuItems(props.moreItems, !online)}
        offline={!online}
        savedAt={savedLabel}
        initial={props.initial}
        songs={plan.canEdit ? songs : baseSongs}
        entry={props.entry}
        live={props.live}
        date={props.date}
        globalTime={props.globalTime}
        services={props.todayServices}
        onPickService={props.onPickService}
        picked={props.picked}
        presence={props.presence}
        headerTools={props.headerTools}
        compare={online ? props.compare : undefined}
        editOther={props.editOther}
        focusActivityId={props.focusActivityId}
        navigate={props.navigate}
        serviceHref={props.serviceHref}
        preload={props.preload}
        flash={props.flash}
        editing={props.editing}
        onEditingChange={props.onEditingChange}
        draft={draftHost}
        onDraftChange={props.onDraftChange}
        prep={props.prep}
        today={props.today}
        {...editingProps}
      />
      {strip ? stripHost ? createPortal(strip, stripHost) : <div className="v3-off-strips">{strip}</div> : null}
    </div>
  );
}
