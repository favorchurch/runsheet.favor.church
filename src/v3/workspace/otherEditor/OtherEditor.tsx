'use client';

/**
 * Another service's activity edited over Compare (runsheet 542): a second draft, of that service's plan, beside
 * this service's own. Every request carries its own channel, and nothing of it reaches this service's Undo or
 * its Apply line.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { loadActions } from '@/v3/recovery/loadActions';
import { timeKey } from '@/v3/actions/CompareTable';
import { useServiceUpdates } from '@/v3/awareness';
import type { AwarenessClient } from '@/v3/awareness/types';
import { HistoryContext } from '@/v3/bulk/history/historyContext';
import { getDraftDevice, type DraftDevice } from '@/v3/draft/device/store';
import { keptDraft } from '@/v3/draft/kept';
import { legacyChanges } from '@/v3/draft/legacy';
import { draftCount, takeAnswer } from '@/v3/draft/model';
import { prepareDraftInput } from '@/v3/draft/prepare';
import { ActivityEditor } from '@/v3/editor/ActivityEditor';
import { EditorDraftContext } from '@/v3/editor/draftContext';
import { MotionProvider } from '@/v3/motion';
import { sendAsMine } from '@/v3/offline/deviceTurn';
import { offlineKey } from '@/v3/offline/store';
import type { OfflineIdentity } from '@/v3/offline/types';
import { SectionEditorContext } from '@/v3/sections/sheet/editorContext';
import { SectionSheet } from '@/v3/sections/sheet/SectionSheet';
import { afterOverlayStep, holdStepsFor, onceStepsLand, useOverlayHistory } from '@/v3/ui/overlayHistory';
import { useCardsDraft, type DraftHost, type ReorderHandle } from '../cardsDraft/useCardsDraft';
import type { WorkspaceSong } from '../types';
import { useOnline } from '../useOnline';
import type { OtherEditorDeps, OtherEditorHandle, OtherEditorRequest } from './OtherEditorMount';
import { coverKeys, EditorServiceContext } from './shared';

type OtherEditorProps = OtherEditorDeps & {
  request: OtherEditorRequest;
  handle: MutableRefObject<OtherEditorHandle | null>;
  /** What the service holds now, for its Compare column. */
  onPlan: (plan: ServicePlan) => void;
  onDone: (request: OtherEditorRequest) => void;
};

/** As long as the draft's own read waits for the device. */
const DEVICE_WAIT_MS = 5_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const stepsLanded = () => new Promise<void>((resolve) => onceStepsLand(resolve));

const NEVER = new Promise<never>(() => undefined);

type Tracked = <A extends unknown[], R>(action: (...args: A) => Promise<R>) => (...args: A) => Promise<R>;

/** The route's Save, made with the columns of the service being saved. */
const serverSend: NonNullable<OtherEditorDeps['send']> = async (input, columns) => {
  const { saveDraft } = await loadActions(() => import('@/server-actions/v3/plan/saveDraft'));
  return sendAsMine(() => saveDraft(prepareDraftInput({ columns }, input)));
};

/**
 * True when the service has unsaved changes waiting: a draft kept from its screen, one on the device (which is
 * also how another tab holds it), or what an older version left. Its page asks about those; nothing is touched.
 */
async function waitingDraft(identity: OfflineIdentity | null, channelId: number, device: DraftDevice | undefined): Promise<boolean> {
  if (!identity) return false;
  const kept = keptDraft(offlineKey(identity, channelId))?.getSnapshot();
  if (kept && (kept.saving || kept.moved || draftCount(kept.draft) > 0)) return true;
  const read = async () => {
    const record = await (device ?? (await getDraftDevice())).load(identity, channelId);
    if (record && draftCount({ ...record.draft, past: [], future: [], reported: [] }) > 0) return true;
    return (await legacyChanges()(identity, channelId)) !== null;
  };
  // A device that fails or does not answer keeps nothing.
  return Promise.race([read().catch(() => false), sleep(DEVICE_WAIT_MS).then(() => false)]);
}

export default function OtherEditor(props: OtherEditorProps) {
  const { request, identity, device, onDone } = props;
  const [clear, setClear] = useState(false);
  const latest = useRef(request);
  latest.current = request;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const waiting = await waitingDraft(identity, latest.current.plan.channelId, device);
      if (cancelled) return;
      if (!waiting) return setClear(true);
      onDone(latest.current);
      latest.current.leave();
    })();
    return () => {
      cancelled = true;
    };
    // Once, on first use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return clear ? <DraftedOtherEditor {...props} /> : null;
}

function DraftedOtherEditor({ request, handle, identity, services: lookups, api, client, send = serverSend, device, running, onPlan, onDone, onDraftChange }: OtherEditorProps) {
  const channelId = request.plan.channelId;
  const [plan, setPlan] = useState(request.plan);
  const planRef = useRef(plan);
  const take = (next: ServicePlan) => {
    planRef.current = next;
    setPlan(next);
    onPlan(next);
  };
  useEffect(() => {
    if (request.plan.loadedAt <= planRef.current.loadedAt) return;
    planRef.current = request.plan;
    setPlan(request.plan);
  }, [request.plan]);

  const aside = useRef<HTMLElement>(null);
  /** The editor is playing its way out: its close, and the step back over it, are still to come. */
  const onTheWayOut = () => Boolean(aside.current?.querySelector('.v3-ed[inert]'));
  /**
   * One of the editor's server actions, which a step back waits for. None starts once closing has begun: one
   * asked for on the way out waits for the editor to be opened again, and a closed editor's is never made.
   */
  const [tracked] = useState(() => <A extends unknown[], R>(action: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    while (onTheWayOut()) await sleep(100);
    return aside.current ? holdStepsFor(action(...args)) : NEVER;
  });
  const services = useMemo<OtherEditorDeps['services']>(
    () =>
      lookups && {
        searchPeople: lookups.searchPeople && tracked(lookups.searchPeople),
        searchSongs: lookups.searchSongs && tracked(lookups.searchSongs),
      },
    [lookups, tracked],
  );

  const sendRef = useRef(send);
  sendRef.current = send;
  const personId = identity?.personId;
  const campus = identity?.campus;
  const draftHost = useMemo<DraftHost>(
    () => ({
      identity: personId === undefined || campus === undefined ? null : { personId, campus },
      over: true,
      device,
      send: (input) => holdStepsFor(sendRef.current(input, planRef.current.columns)),
    }),
    [personId, campus, device],
  );

  const [editingId, setEditingId] = useState<number | null>(null);
  const [songsById, setSongsById] = useState<Readonly<Record<number, WorkspaceSong>>>({});
  const songs = useMemo(
    () => Object.fromEntries(plan.activities.flatMap((row) => (row.songItemId !== null && songsById[row.songItemId] ? [[row.id, [songsById[row.songItemId]]]] : []))),
    [plan.activities, songsById],
  );
  const busyRef = useRef(false);
  const [, setBusy] = useState(false);
  const reorder = useRef<ReorderHandle | null>(null);
  /** Saves that have stored something: a read asked before one is out of date. */
  const stores = useRef(0);
  const offline = !useOnline();
  const draft = useCardsDraft({
    host: draftHost,
    plan,
    rows: plan.activities,
    songs,
    view: 'cards',
    offline,
    editingId,
    setEditingId,
    busyRef,
    setBusy,
    onStored: (before, result) => {
      stores.current += 1;
      take({ ...planRef.current, activities: takeAnswer(planRef.current, before, result).plan.activities });
    },
    reorder,
    openTable: () => undefined,
    openCards: () => undefined,
    newRow: () => ({}),
  });
  const savingRef = useRef(draft.saving);
  savingRef.current = draft.saving;
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  /** Someone else's change landed: a newer read reaches the draft, which says where the two differ. */
  const reload = async (): Promise<void> => {
    // A read made around a Save may hold the values from before it: it is asked for after. Nor is one asked
    // on the editor's way out, as it would still be in flight at the step back, or once the editor is gone.
    while ((savingRef.current || onTheWayOut()) && !gone.current) await sleep(100);
    await stepsLanded();
    if (gone.current) return;
    const before = stores.current;
    const result = await tracked(api.loadPlan)(channelId).catch(() => null);
    if (!result?.success || gone.current) return;
    if (savingRef.current || stores.current !== before) return reload();
    if (result.plan.loadedAt > planRef.current.loadedAt) take(result.plan);
  };

  /** The tap last answered with an editor. */
  const opened = useRef(0);
  const shown = editingId === null ? undefined : draft.editor(editingId, draft.rows);
  const editing = shown?.activity;
  const open = editing !== undefined;

  /** The tap the open editor came from. */
  const from = useRef(request);
  const latest = useRef(request);
  latest.current = request;
  useEffect(() => {
    if (editingId === latest.current.activityId) from.current = latest.current;
  }, [editingId]);

  const close = () => {
    setEditingId(null);
    const { opener, place, activityId } = from.current;
    // The column may have been drawn anew around a saved title.
    const control = opener?.isConnected ? opener : document.querySelector<HTMLElement>(`[data-cmp-return="${timeKey(channelId, activityId)}"]`);
    if (!control) return;
    control.focus({ preventScroll: true });
    if (place.table) place.table.scrollLeft = place.left;
    if (window.scrollY !== place.y) window.scrollTo(0, place.y);
  };
  useOverlayHistory(open, close, { canClose: () => draft.canClose(close) });
  useEffect(() => (open ? coverKeys() : undefined), [open]);
  useLayoutEffect(() => {
    const mine: OtherEditorHandle = { leaveFor: draft.ask, pending: () => opened.current !== latest.current.seq };
    handle.current = mine;
    return () => {
      if (handle.current === mine) handle.current = null;
    };
  });
  useEffect(() => onDraftChange?.(draft.open), [onDraftChange, draft.open]);
  useEffect(() => () => onDraftChange?.(false), [onDraftChange]);

  /** An editor on its way out would close what is opened in it, so that opens in a new one. */
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!draft.ready || opened.current === request.seq) return;
    // A closed editor's step back lands first: an entry added before that would be the one it leaves. A later
    // tap anywhere in compare replaces what waits here.
    return afterOverlayStep(() => {
      opened.current = request.seq;
      if (onTheWayOut()) setRound((was) => was + 1);
      draft.openEditor(request.activityId);
    });
    // Once for each tap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.ready, request.seq]);
  /** Closed, and nothing of it left on screen: the next tap reads afresh. */
  const wasOpen = useRef(false);
  // Another tab wrote a draft of this service: it is answered on the service's page, never from here.
  useEffect(() => {
    if (!draft.found) return;
    onDone(latest.current);
    // Found before the editor opened: the tap still goes somewhere.
    if (!wasOpen.current) latest.current.leave();
  }, [draft.found, onDone]);
  // The activity was deleted by someone else.
  useEffect(() => {
    if (editingId !== null && draft.ready && !open) setEditingId(null);
  }, [editingId, draft.ready, open]);
  useEffect(() => {
    if (editingId !== null) wasOpen.current = true;
    // Unsaved changes keep it mounted (its Review list can be left), so that leaving the page still asks.
    else if (wasOpen.current && !draft.showing && !draft.saving && !draft.dirty) onDone(latest.current);
  }, [editingId, draft.showing, draft.saving, draft.dirty, onDone]);

  const songId = editing?.songItemId ?? null;
  useEffect(() => {
    if (songId === null || songsById[songId]) return;
    void tracked(api.loadSong)({ songId, title: '' }).then(
      (result) => {
        const song = result.success ? result.song : null;
        if (song) setSongsById((was) => ({ ...was, [songId]: { id: songId, title: song.cleanTitle || song.title, key: song.key, bpm: song.bpm } }));
      },
      () => undefined,
    );
  }, [songId, songsById, api, tracked]);

  // The editor's and the sheet's stylesheets; Jest cannot parse them.
  useEffect(() => {
    import('@/v3/editor/styles').catch(() => undefined);
    import('@/v3/sections/sheet/styles').catch(() => undefined);
  }, []);

  /** The heading whose timing sheet is open. */
  const [sheet, setSheet] = useState<number | null>(null);

  return (
    <MotionProvider serviceRunning={running}>
      {/* The classes the editor, its sheet and its toasts are styled under; it takes no box of its own. */}
      <div className="v3-ws v3-ws-cmp" style={{ display: 'contents' }}>
        {shown && editing ? (
          <aside ref={aside} className="v3-svc-side v3-ws-editor v3-ws-cmp-ed" aria-label="Edit activity">
            <HistoryContext.Provider key={round} value={null}>
              <EditorDraftContext.Provider value={shown.draft}>
                {/* Compare's columns read the runsheet's own clock, and so does the editor over them. */}
                <SectionEditorContext.Provider value={{ clockShift: 0, openTiming: plan.sectionsEnabled ? () => setSheet(draft.resolve(editing.id)) : undefined }}>
                  <EditorServiceContext.Provider value={request.name}>
                    <ActivityEditor activity={editing} plan={plan} services={services} onClose={close} />
                  </EditorServiceContext.Provider>
                </SectionEditorContext.Provider>
              </EditorDraftContext.Provider>
            </HistoryContext.Provider>
          </aside>
        ) : null}
        {shown && sheet !== null ? (
          <SectionSheet
            key={sheet}
            rows={shown.draft.rows}
            id={sheet}
            mode="timing"
            serviceStart={plan.serviceStartMinutes}
            drafting
            fixedMinutes={sheet < 0}
            save={async (change) => {
              draft.section(change, true);
              setSheet(null);
              return { status: 'saved' };
            }}
            onClose={() => setSheet(null)}
          />
        ) : null}
        {draft.elements}
        {editing ? <Presence plan={plan} itemId={editing.id} client={client} tracked={tracked} onRemoteChange={reload} /> : null}
      </div>
    </MotionProvider>
  );
}

/**
 * This person in the other service while its editor is open, and what others change there. The "seen" marker
 * is never written: the person has not seen that service's changes.
 */
function Presence({ plan, itemId, client, tracked, onRemoteChange }: { plan: ServicePlan; itemId: number; client: AwarenessClient; tracked: Tracked; onRemoteChange: () => void }) {
  const mine = useMemo<AwarenessClient>(
    () => ({
      getAwareness: tracked((channelId) => client.getAwareness(channelId)),
      getChanges: tracked((channelId, since, wanted) => client.getChanges(channelId, since, wanted)),
      heartbeat: tracked((input) => client.heartbeat(input)),
      poll: client.poll && tracked((input) => client.poll!(input)),
      markSeen: async () => ({ success: true, available: true, seenMarker: null }),
      // Closing the editor leaves and steps back over its history entry at once: the step goes first. A
      // later step waits for the leave like for any other.
      leave: async (channelId) => {
        await stepsLanded();
        return holdStepsFor(client.leave(channelId));
      },
    }),
    [client, tracked],
  );
  useServiceUpdates({ channelId: plan.channelId, activities: plan.activities, columns: plan.columns, client: mine, editingItemId: itemId, loadedAt: plan.loadedAt, onRemoteChange });
  return null;
}
