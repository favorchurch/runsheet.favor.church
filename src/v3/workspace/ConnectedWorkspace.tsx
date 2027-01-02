'use client';

import { ClockIcon } from '@heroicons/react/24/outline';
import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types';
import { useRouter } from 'next/navigation';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { CampusClock } from '@/lib/runsheetLiveProgress';
import { loadActions } from '@/v3/recovery/loadActions';
import { sendAsMine } from '@/v3/offline/deviceTurn';
import { prepareSaveFieldInput } from '@/lib/v3/plan/clientSave';
import { htmlToPlainText } from '@/lib/richText';
import type { PlanActivity, PlanKeyRole, ServicePlan } from '@/lib/v3/plan/types';
import { TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { currentServiceKeys, keyEditWrites, type OtherServiceKeyResult, type OtherServiceKeyTarget } from '@/v3/songs/key';
import { newOpId } from '@/v3/offline/draft';
import {
  addActivity,
  deleteActivity,
  duplicateActivity,
  moveActivity,
  restoreActivity,
} from '@/server-actions/v3/plan/activities';
import type { CopyUndoClient } from '@/v3/draft/copyUndo';
import { RunsheetArrived } from '@/v3/arrival/runsheet/RunsheetStage';
import { ServiceActionsHost } from '@/v3/actions/ServiceActions';
import { connectServiceActions } from '@/v3/actions/connected';
import type { EditorServices } from '@/v3/editor/types';
import { useActivityEditing, type UseActivityEditingOptions } from '@/v3/editor/useActivityEditing';
import { askToLeave } from '@/v3/draft/leave/guard';
import { onKeptSettled } from '@/v3/draft/kept';
import { legacyChanges } from '@/v3/draft/legacy';
import { describeLostChanges } from '@/v3/draft/lost';
import { LostChangesNote } from '@/v3/draft/ui/LostChangesNote';
import { isAppOutdated, reportActionError } from '@/v3/recovery/appUpdate';
import { useLostChanges } from '@/v3/draft/useLostChanges';
import { prepareDraftInput } from '@/v3/draft/prepare';
import type { DraftHost } from './cardsDraft/useCardsDraft';
import { serviceWindow, type ServiceSchedule } from '@/v3/live-edit/lifecycle';
import { useCampusClock } from '@/v3/live-edit/useCampusClock';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import { connectPrep } from '@/v3/prep/connected';
import { prepEvent, withStart } from '@/v3/prep/model';
import type { PrepHost } from '@/v3/prep/types';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { useShell, useShellDestination, useShellLiveNavScope } from '@/v3/shell/ShellContext';
import { OfflineWorkspace } from '@/v3/offline/OfflineWorkspace';
import { createServerBindings } from '@/v3/offline/serverBindings';
import type { OfflineIdentity } from '@/v3/offline/types';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import { CHANGE_AWARENESS_ON, ServiceWorkspace, type ServiceWorkspaceProps, type TodayChoice } from './ServiceWorkspace';
import type { GlobalViewerTime } from './globalTime';
import { OtherEditorMount, type OtherEditorControls } from './otherEditor/OtherEditorMount';
import type { EditOther } from './otherEditor/shared';
import { connectKeyRoleSource } from './rolePicker/connected';
import { KeyRoleSourceContext } from './rolePicker/source';
import type { OnRoleSaved } from './rolePicker/useRolePicker';
import { noteLoadedAhead } from './loadedAhead';
import { HeldContext } from './savedView';
import type { WorkspaceActions, WorkspaceSong } from './types';
import { WorkspaceNoAccess, WorkspaceSignedOut } from './states';
import { RosterMarkContext, useCurrentRoster, type Refusal, type RosterMark } from './useCurrentRoster';
import { PersonContext, ReorderingContext } from './workspaceContext';
// T12: change awareness, presence and version history on the real route.
import { PresenceAvatars, useServiceUpdates } from '@/v3/awareness';
import { awarenessClient } from '@/v3/awareness/client';
import type { AwarenessClient } from '@/v3/awareness/types';
import { VersionHistory } from '@/v3/history';
import { historyClient } from '@/v3/history/client';
import { Toast, type MenuItem } from '@/v3/ui';
import { releaseOverlayEntry } from '@/v3/ui/overlayHistory';
// end T12
// Issue 308: apply this visit's saves to the day's other services.
import { ApplySheet } from '@/v3/apply/ApplySheet';
import { serverApplyClient } from '@/v3/apply/client';
import { ApplyContext, useApplyController } from '@/v3/apply/useApply';
// Issue 309: reset to the default template, and putting the runsheet back.
import { RESET_POINT_FIELD_KEY } from '@/lib/v3/reset/types';
import { connectReset } from '@/v3/reset/client';
import { ResetSheet } from '@/v3/reset/ResetSheet';
import { ResetContext, useReset } from '@/v3/reset/useReset';
import { useOnline } from './useOnline';

/** "9:46 AM" in the viewer's own clock. Read after mount so the server and first paint agree. */
function useLocalTime(iso: string): string | undefined {
  const [label, setLabel] = useState<string>();
  useEffect(() => {
    const date = new Date(iso);
    setLabel(Number.isNaN(date.getTime()) ? undefined : date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));
  }, [iso]);
  return label;
}

// T11: Rock lookups for the activity editor. Both actions authorize the caller on the server. The
// editor's server actions load on first use, so the workspace loads without them until someone edits.
const EDITOR_SERVICES: EditorServices = {
  searchPeople: async (query) => {
    const { searchRockPeople } = await loadActions(() => import('@/server-actions/searchRockPeople'));
    return (await searchRockPeople(query)).map((person) => ({ id: person.id, name: person.name }));
  },
  searchSongs: async (query) => {
    const { rockSearchSongs } = await loadActions(() => import('@/server-actions/rockSearchSongs'));
    const result = await rockSearchSongs(query);
    if (!result.success) throw new Error(result.error ?? 'Song search failed.');
    return result.songs.map((song) => ({ id: song.id, title: song.cleanTitle, ...(song.key ? { key: song.key } : {}) }));
  },
};

/** For a workspace mounted out of sight: the store "is not there", so nothing is joined, polled or left. */
const HELD_AWARENESS: AwarenessClient = {
  ...awarenessClient,
  heartbeat: async () => ({ success: true, available: false }),
  leave: async () => ({ success: true, available: false }),
};
const NEVER = new Promise<never>(() => undefined);

// T21: the service just chosen in the Runsheet tab's picker. The tab remounts the workspace for the
// new service (nothing of the old one's edit visit or save queue carries over), so the choice is
// handed across the remount here: the new workspace starts at its top with focus on the picker.
let pickedService: number | null = null;

export interface ConnectedWorkspaceProps {
  plan: ServicePlan;
  title: string;
  time?: string;
  /** "Sun 13 Dec". */
  date?: string;
  sub: string;
  /** A Global runsheet read in the viewer's zone (#286). */
  globalTime?: GlobalViewerTime;
  songs: Record<number, WorkspaceSong[]>;
  /** T21: when and where the service runs, read from its runsheet name. */
  schedule: ServiceSchedule;
  /** The campus clock as the server read it. */
  clock: CampusClock;
  /** The Runsheet tab (no Back, title picker) or a link from Services, Home, Roster or a share. */
  entry?: 'tab' | 'link';
  /** Where Back goes when the route already knows: '/' for a runsheet opened from Home. Default Services. */
  backHref?: string;
  /** For the picker, distinguish a chosen service from its automatic fallback. */
  explicitSelection?: boolean;
  /** Today's services on the campus, for the tab's picker. */
  services?: readonly TodayChoice[];
  /**
   * T22 (A16): the signed-in person and the runsheet's campus. With it the workspace keeps a device
   * copy for reading offline and offers what an earlier version kept there, composed with the same edit
   * visit, awareness and service actions.
   */
  identity?: OfflineIdentity;
  /**
   * Runsheet 542: whose draft the device keeps, on a route that gives no `identity` (the Runsheet tab, which
   * has no offline copy). Unused while Save and Cancel is off.
   */
  draftIdentity?: OfflineIdentity;
  /** `?activity=`: opens at this activity, its editor open for a planner who may edit now (compare's links). */
  openActivityId?: number;
}

/** The editor, the grid and the Undo writes (one set per visit) under the workspace. */
function LiveEditingWorkspace({
  workspace,
  options,
  flushRef,
}: {
  workspace: ServiceWorkspaceProps;
  options: UseActivityEditingOptions;
  flushRef: MutableRefObject<(() => void) | undefined>;
}) {
  const editing = useActivityEditing(options);
  flushRef.current = editing.flushSaves;
  return <ServiceWorkspace {...workspace} {...editing} />;
}

/** In the workspace's place once this person may not see the runsheet: what the refused page shows, which also deletes the device's copy. */
function RefusedWorkspace({ channelId, refused }: { channelId: number; refused: Refusal }) {
  const ids = useMemo(() => [channelId], [channelId]);
  // An ended session takes nothing from the device, as when its page is asked for: the person may still have access.
  if (refused === 'signed-out') return <WorkspaceSignedOut />;
  return (
    <RunsheetArrived refused={ids}>
      <WorkspaceNoAccess />
    </RunsheetArrived>
  );
}

/** The runsheet with its current roster names, or, when the answer to reading them is a refusal, nothing of it. */
export function ConnectedWorkspace(props: ConnectedWorkspaceProps) {
  const router = useRouter();
  const held = useContext(HeldContext);
  // Not the workspace's own reload, which waits while a draft holds the tab on its day: changed access does not wait.
  const readPageAgain = useCallback(() => router.refresh(), [router]);
  const { plan, mark, refused } = useCurrentRoster(props.plan, held, readPageAgain);
  if (refused) return <RefusedWorkspace channelId={props.plan.channelId} refused={refused} />;
  return <OpenWorkspace {...props} current={plan} rosterMark={mark} />;
}

/**
 * The service workspace on a real runsheet: binds the V3 plan actions (each one authorizes the
 * caller on the server) to this channel and reloads the plan from Rock after a structural change.
 * T21: the same workspace serves the Runsheet tab and every service link (SPEC 13.1); a planner edits
 * a running service directly and may switch to reading with Finish editing (13.4).
 */
function OpenWorkspace({ plan: loaded, current, rosterMark, title, time, date, sub, globalTime, songs, schedule, clock, entry = 'link', backHref, explicitSelection = false, services, identity, draftIdentity, openActivityId }: ConnectedWorkspaceProps & { current: ServicePlan; rosterMark: RosterMark | null }) {
  const router = useRouter();
  // Issue 543: a prep start just stored shows at once and stays until the reloaded plan brings it.
  const [storedStart, setStoredStart] = useState<{ plan: ServicePlan; start: number } | null>(null);
  const held = useContext(HeldContext);
  // Runsheet 542: while a draft is open the tab stays on its day, so nothing reloads it onto the next one.
  const draftOpen = useRef(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [dayDue, setDayDue] = useState(false);
  const dayHeld = useRef(false);
  const onDraftChange = useCallback((open: boolean) => {
    draftOpen.current = open;
    setHasDraft(open);
  }, []);
  // Runsheet 542: another service's editor over compare. Its unsaved draft holds the tab on its day too.
  const otherEditor = useRef<OtherEditorControls>(null);
  const otherDraftOpen = useRef(false);
  const [hasOtherDraft, setHasOtherDraft] = useState(false);
  const onOtherDraftChange = useCallback((open: boolean) => {
    otherDraftOpen.current = open;
    setHasOtherDraft(open);
  }, []);
  const editOther = useCallback<EditOther>((...tap) => otherEditor.current?.editOther(...tap) ?? null, []);
  const reload = useCallback(() => {
    // In an outdated tab a refresh is a full page load, which would take the message and the Reload notice with it (issue 806).
    if (!dayHeld.current && !isAppOutdated()) router.refresh();
  }, [router]);
  const plan = useMemo(() => (storedStart?.plan === loaded ? withStart(current, storedStart.start) : current), [loaded, current, storedStart]);
  const shell = useShell();
  const savedAt = useLocalTime(plan.loadedAt);
  const channelId = plan.channelId;
  const workspacePath = entry === 'tab' ? '/runsheet' : '/services/' + channelId;
  useShellLiveNavScope(workspacePath, extractRunsheetCampus(plan.name), schedule.dateKey && !schedule.template && (entry === 'link' || explicitSelection) ? channelId : undefined, false, held);
  // Issue 308: every confirmed save and activity action goes through this, whatever view made it.
  const apply = useApplyController(channelId, serverApplyClient);
  apply.setSource(plan, songs);
  const editorServices = useMemo(() => apply.wrapServices(EDITOR_SERVICES), [apply]);
  const history = useMemo(() => apply.wrapHistory(historyClient), [apply]);

  // Runsheet 255: a section change is one call; what it stored joins the Apply list like any save.
  const sectionChange = useMemo(() => {
    const send = apply.wrapSectionChange(async (input) => {
      const { applySectionChange } = await loadActions(() => import('@/server-actions/v3/plan/applySectionChange'));
      return applySectionChange(input);
    });
    return (input: Parameters<NonNullable<WorkspaceActions['applySectionChange']>>[0]) => send({ channelId, ...input });
  }, [apply, channelId]);

  const actions = useMemo<WorkspaceActions | undefined>(
    () =>
      plan.canEdit
        ? apply.wrapActions({
            addActivity: (input) => addActivity({ channelId, ...input }),
            moveActivity: (input) => moveActivity({ channelId, ...input }),
            duplicateActivity: (input) => duplicateActivity({ channelId, ...input }),
            deleteActivity: (input) => deleteActivity({ channelId, ...input }),
            restoreActivity: (input) => restoreActivity({ channelId, ...input }),
            applySectionChange: sectionChange,
            refresh: reload,
          })
        : undefined,
    [plan.canEdit, channelId, reload, apply, sectionChange],
  );

  // T21: lifecycle by campus time and the edit visit. A new campus day sends the tab looking for
  // that day's service; a link keeps its service and only its phase moves on.
  const span = useMemo(() => serviceWindow(plan.activities, plan.serviceStartMinutes), [plan.activities, plan.serviceStartMinutes]);
  const flushRef = useRef<(() => void) | undefined>(undefined);
  const goToNewDay = useCallback(() => {
    flushRef.current?.();
    // The replace below stays on this path, so an open editor's entry would keep its mark (issue 759).
    releaseOverlayEntry();
    // The new day's service is chosen afresh: the pinned one is not today's any more.
    router.replace('/runsheet', { scroll: false });
  }, [router]);
  const onNewDay = useCallback(() => {
    if (!draftOpen.current && !otherDraftOpen.current) return goToNewDay();
    dayHeld.current = true;
    setDayDue(true);
  }, [goToNewDay]);
  // Saved or discarded: the tab moves on now.
  useEffect(() => {
    if (!dayDue || hasDraft || hasOtherDraft) return;
    dayHeld.current = false;
    setDayDue(false);
    goToNewDay();
  }, [dayDue, hasDraft, hasOtherDraft, goToNewDay]);
  const live = useLiveService({
    serviceId: channelId,
    canEdit: plan.canEdit,
    schedule,
    window: span,
    clock,
    onNewDay: entry === 'tab' ? onNewDay : undefined,
  });
  // The campus's own date: `live.clock` is dated as the service while that runs across midnight.
  const { dateKey: today } = useCampusClock({ initial: clock, timeZone: schedule.timeZone, frozen: schedule.dateKey === null });
  // A template is not a service: it keeps Services highlighted.
  useShellDestination(live.phase === 'template' ? 'services' : undefined);
  const [picked] = useState(() => {
    const was = pickedService === channelId;
    pickedService = null;
    return was;
  });
  const onPickService = useCallback(
    (id: number) => {
      if (id === channelId && explicitSelection) return;
      if (id !== channelId) {
        pickedService = id;
        // As for a new day: closing the editor with this service must not step back over the pick.
        releaseOverlayEntry();
      }
      router.replace(`/runsheet?service=${id}`, { scroll: false });
    },
    [channelId, explicitSelection, router],
  );
  // The tab keeps the service it opened: a reload after a change (router.refresh) must not move a
  // planner to another service when the clock passes a planned end. The address names it, without
  // a navigation.
  useEffect(() => {
    if (entry !== 'tab') return;
    const query = new URLSearchParams(window.location.search);
    const key = explicitSelection ? 'service' : 'autoService';
    const otherKey = explicitSelection ? 'autoService' : 'service';
    if (query.get(key) === String(channelId) && !query.has(otherKey)) return;
    query.delete(otherKey);
    query.set(key, String(channelId));
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${query}`);
  }, [entry, channelId, explicitSelection]);

  // A link from compare names an activity once; the address drops it so a reload opens the service
  // as usual, without a navigation. Drop it before the editor pushes its history entry.
  useLayoutEffect(() => {
    if (openActivityId === undefined) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('activity')) return;
    url.searchParams.delete('activity');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, [openActivityId]);

  // T11: a step of Undo writes a cell through saveField, rich text sanitised in the browser first.
  const { columns } = plan;
  const save = useMemo<FieldSaveTransport>(
    () =>
      apply.wrapSave(async (request) => {
        const { saveField } = await loadActions(() => import('@/server-actions/v3/plan/saveField'));
        return saveField(prepareSaveFieldInput({ columns }, { channelId, ...request }));
      }),
    [channelId, columns, apply],
  );
  const server = useMemo(() => {
    if (!identity) return null;
    const bound = apply.wrapServer(createServerBindings({ channelId, columns, refresh: reload }));
    return { ...bound, actions: { ...bound.actions, applySectionChange: sectionChange } };
  }, [identity, channelId, columns, reload, apply, sectionChange]);

  // Runsheet 251 (K1/K2): other same-day services that share a song. Never read on page open — loaded
  // lazily only after a key is set in this visit, and saved through saveDraft so title+key move together.
  const [otherServicePlans, setOtherServicePlans] = useState<Array<{ channelId: number; time: string; plan: ServicePlan }>>([]);
  const otherPlansRef = useRef(otherServicePlans);
  otherPlansRef.current = otherServicePlans;
  const otherLoadStarted = useRef<number | null>(null);
  const pendingOtherTitlesRef = useRef<Map<string, { base: string; value: string }>>(new Map());
  useEffect(() => {
    otherLoadStarted.current = null;
    pendingOtherTitlesRef.current.clear();
    setOtherServicePlans([]);
  }, [channelId]);

  const loadOtherServicePlans = useCallback(() => {
    if (!loaded.canEdit || !loaded.songKeysEnabled || held) return;
    if (otherLoadStarted.current === channelId) return;
    otherLoadStarted.current = channelId;
    const requestedChannel = channelId;
    void (async () => {
      try {
        const [{ listApplyTargets }, { getServicePlan }] = await Promise.all([
          loadActions(() => import('@/server-actions/v3/apply/listApplyTargets')),
          loadActions(() => import('@/server-actions/v3/plan/getServicePlan')),
        ]);
        const listed = await listApplyTargets(requestedChannel);
        if (otherLoadStarted.current !== requestedChannel) return;
        if (!listed.success) {
          otherLoadStarted.current = null;
          return;
        }
        let anyFailed = false;
        const results = await Promise.all(
          listed.targets.map(async (target) => {
            try {
              const read = await getServicePlan(target.channelId);
              if (!read.success) {
                anyFailed = true;
                return null;
              }
              return read.plan.songKeysEnabled ? { channelId: target.channelId, time: target.time || target.name, plan: read.plan } : null;
            } catch {
              anyFailed = true;
              return null;
            }
          }),
        );
        if (otherLoadStarted.current === requestedChannel) {
          setOtherServicePlans(results.filter((item): item is { channelId: number; time: string; plan: ServicePlan } => item !== null));
          if (anyFailed) otherLoadStarted.current = null;
        }
      } catch {
        if (otherLoadStarted.current === requestedChannel) otherLoadStarted.current = null;
      }
    })();
  }, [loaded.canEdit, loaded.songKeysEnabled, channelId, held]);

  const otherServiceKeyTargets = useCallback(
    (songItemId: number, currentItemId: number): readonly OtherServiceKeyTarget[] => {
      const siblingKey = loaded.activities.find((a) => a.id === currentItemId)?.siblingKey;
      const matches: OtherServiceKeyTarget[] = [];
      for (const other of otherServicePlans) {
        const sameSong = other.plan.activities.filter((a) => a.songItemId === songItemId);
        if (sameSong.length === 0) continue;
        // Match unambiguously: exact siblingKey match, or the only occurrence of that song in the other service.
        const chosen = (siblingKey ? sameSong.find((a) => a.siblingKey === siblingKey) : undefined) ?? (sameSong.length === 1 ? sameSong[0] : undefined);
        if (!chosen) continue;
        matches.push({
          channelId: other.channelId,
          time: other.time,
          itemId: chosen.id,
          songItemId,
          currentKeys: currentServiceKeys(chosen).text,
        });
      }
      return matches;
    },
    [loaded.activities, otherServicePlans],
  );

  const applyKeyToOtherService = useCallback(
    async (target: OtherServiceKeyTarget, keys: string): Promise<OtherServiceKeyResult> => {
      const other = otherPlansRef.current.find((entry) => entry.channelId === target.channelId);
      const activity = other?.plan.activities.find((a) => a.id === target.itemId);
      if (!other || !activity) return { ok: false, error: `Could not find that song in ${target.time}.` };
      const pendingKey = `${target.channelId}|${target.itemId}`;
      const currentTitle = activity.fields[TITLE_FIELD_KEY] ?? activity.title;
      // G1: drop a remembered title if the local row's title no longer equals its original base.
      let rememberedTitle = pendingOtherTitlesRef.current.get(pendingKey);
      if (rememberedTitle !== undefined && currentTitle !== rememberedTitle.base) {
        pendingOtherTitlesRef.current.delete(pendingKey);
        rememberedTitle = undefined;
      }
      const rawKey = (a: PlanActivity) => a.fields[SONG_KEYS_FIELD_KEY] ?? a.songKeys ?? '';
      const rawTitle = (a: PlanActivity) => a.fields[TITLE_FIELD_KEY] ?? a.title;
      const writes = keyEditWrites(activity, keys);
      const keyWrite = writes.find(([field]) => field === SONG_KEYS_FIELD_KEY);
      const keyUnchanged = keyWrite !== undefined && keyWrite[1] === rawKey(activity);
      // G2 / H1: re-read this one service before writing when a remembered title is active or when
      // the key write would send equal base and value, so unchanged key values cannot falsely report
      // "stored" after someone else changed Rock.
      if (rememberedTitle !== undefined || keyUnchanged) {
        let freshActivity: PlanActivity | undefined;
        try {
          const { getServicePlan } = await loadActions(() => import('@/server-actions/v3/plan/getServicePlan'));
          const read = await getServicePlan(target.channelId);
          if (!read.success) return { ok: false, error: `Could not save key for ${target.time}.` };
          freshActivity = read.plan.activities.find((a) => a.id === target.itemId);
        } catch (error) {
          reportActionError(error);
          return { ok: false, error: `Could not save key for ${target.time}.` };
        }
        if (!freshActivity) return { ok: false, error: `Could not save key for ${target.time}.` };
        const freshRow = freshActivity;
        const keyChanged = rawKey(freshRow) !== rawKey(activity);
        const titleChanged = rawTitle(freshRow) !== rawTitle(activity);
        const songChanged = (freshRow.songItemId ?? null) !== (activity.songItemId ?? null);
        if (keyChanged || titleChanged || songChanged) {
          setOtherServicePlans((prev) =>
            prev.map((entry) =>
              entry.channelId !== target.channelId
                ? entry
                : {
                    ...entry,
                    plan: {
                      ...entry.plan,
                      activities: entry.plan.activities.map((a) => (a.id === target.itemId ? freshRow : a)),
                    },
                  },
            ),
          );
          if (titleChanged || songChanged) pendingOtherTitlesRef.current.delete(pendingKey);
          const what =
            titleChanged && keyChanged ? 'Title and key' : titleChanged ? 'Title' : keyChanged ? 'Key' : 'Song';
          return { ok: false, error: `${what} changed in ${target.time} by someone else.` };
        }
      }
      if (rememberedTitle !== undefined && !writes.some(([field]) => field === TITLE_FIELD_KEY)) {
        if (currentTitle === rememberedTitle.value) pendingOtherTitlesRef.current.delete(pendingKey);
        else writes.push([TITLE_FIELD_KEY, rememberedTitle.value]);
      }
      const { saveDraft } = await loadActions(() => import('@/server-actions/v3/plan/saveDraft'));
      const result = await sendAsMine(() =>
        saveDraft(
          prepareDraftInput(
            { columns: other.plan.columns },
            {
              channelId: target.channelId,
              saveKey: newOpId(),
              baseOrder: other.plan.activities.map((a) => a.id),
              fields: writes.map(([field, value]) => ({
                itemId: target.itemId,
                field,
                baseValue: field === SONG_KEYS_FIELD_KEY ? (activity.fields[SONG_KEYS_FIELD_KEY] ?? activity.songKeys ?? '') : (activity.fields[field] ?? activity.title),
                value,
                ...(field === SONG_KEYS_FIELD_KEY ? { songItemId: target.songItemId } : {}),
              })),
              newRows: [],
              groups: [],
              moves: [],
              deletes: [],
            },
          ),
        ),
      );

      const patchActivity = (updates: ReadonlyArray<readonly [string, string]>) => {
        if (updates.length === 0) return;
        setOtherServicePlans((prev) =>
          prev.map((entry) =>
            entry.channelId !== target.channelId
              ? entry
              : {
                  ...entry,
                  plan: {
                    ...entry.plan,
                    activities: entry.plan.activities.map((a) => {
                      if (a.id !== target.itemId) return a;
                      const fields = { ...a.fields };
                      let songKeys = a.songKeys;
                      let title = a.title;
                      let titleText = a.titleText;
                      for (const [field, value] of updates) {
                        fields[field] = value;
                        if (field === SONG_KEYS_FIELD_KEY) songKeys = value || undefined;
                        if (field === TITLE_FIELD_KEY) {
                          title = value;
                          titleText = htmlToPlainText(value);
                        }
                      }
                      const { songKeys: _old, ...rest } = a;
                      return { ...rest, ...(songKeys ? { songKeys } : {}), title, titleText, fields };
                    }),
                  },
                },
          ),
        );
      };

      if (result.status === 'saved') {
        const keyStored = result.items.some(
          (item) => item.target.kind === 'field' && item.target.itemId === target.itemId && item.target.field === SONG_KEYS_FIELD_KEY && item.state === 'stored',
        );
        const notStored = result.items.find((item) => item.state !== 'stored');
        if (!keyStored || notStored) {
          return { ok: false, error: notStored?.error || `Could not save key for ${target.time}.` };
        }
        pendingOtherTitlesRef.current.delete(pendingKey);
        patchActivity(writes);
        return { ok: true };
      }

      if (result.status === 'review') {
        const theirs: Array<readonly [string, string]> = [];
        for (const conflict of result.conflicts) {
          if (conflict.kind === 'value' && conflict.itemId === target.itemId) {
            theirs.push([conflict.field, conflict.theirs]);
          }
        }
        patchActivity(theirs);
        const hasTitle = result.conflicts.some((c) => c.kind === 'value' && c.field === TITLE_FIELD_KEY);
        if (hasTitle) pendingOtherTitlesRef.current.delete(pendingKey);
        const hasKey = result.conflicts.some((c) => c.kind === 'value' && c.field === SONG_KEYS_FIELD_KEY);
        const what = hasTitle && hasKey ? 'Title and key' : hasTitle ? 'Title' : 'Key';
        return { ok: false, error: `${what} changed in ${target.time} by someone else.` };
      }

      if (result.status === 'partial') {
        const storedUpdates = writes.filter(([field]) =>
          result.items.some((item) => item.target.kind === 'field' && item.target.itemId === target.itemId && item.target.field === field && item.state === 'stored'),
        );
        const titleWrite = writes.find(([field]) => field === TITLE_FIELD_KEY);
        if (titleWrite) {
          const titleItem = result.items.find(
            (item) => item.target.kind === 'field' && item.target.itemId === target.itemId && item.target.field === TITLE_FIELD_KEY,
          );
          if (titleItem?.state === 'stored' || titleItem?.state === 'review') {
            pendingOtherTitlesRef.current.delete(pendingKey);
          } else {
            pendingOtherTitlesRef.current.set(pendingKey, { base: currentTitle, value: titleWrite[1] });
          }
        }
        patchActivity(storedUpdates);
        const refused = result.items.find((item) => item.state !== 'stored');
        return { ok: false, error: refused?.error || `Could not save all changes for ${target.time}.` };
      }

      return { ok: false, error: (result.status === 'failed' ? result.error : undefined) || `Could not save key for ${target.time}.` };
    },
    [],
  );

  // Runsheet 542: the one Save of a draft. Both routes have the person, so both keep the draft on the device.
  const personId = (identity ?? draftIdentity)?.personId;
  const campus = (identity ?? draftIdentity)?.campus;
  const draftHost = useMemo<DraftHost>(
    () => ({
      identity: personId === undefined || campus === undefined ? null : { personId, campus },
      legacy: legacyChanges(),
      keep: true,
      broughtBack: apply.broughtBack,
      onKeySet: loadOtherServicePlans,
      otherServiceKeyTargets,
      applyKeyToOtherService,
      send: apply.wrapDraft(async (input) => {
        const { saveDraft } = await loadActions(() => import('@/server-actions/v3/plan/saveDraft'));
        return sendAsMine(() => saveDraft(prepareDraftInput({ columns }, input)));
      }),
    }),
    [personId, campus, columns, apply, loadOtherServicePlans, otherServiceKeyTargets, applyKeyToOtherService],
  );

  // Issue 555: what someone who may no longer edit had not saved. It can be copied or deleted, never saved.
  const { lost, remove: removeLost } = useLostChanges(loaded, draftHost.identity, draftHost.legacy);
  const lostText = useMemo(() => {
    if (!lost) return null;
    const names = new Map(Object.values(songs).flat().map((song) => [Number(song.id), song.title]));
    return describeLostChanges(loaded, lost.draft, [title, time, date].filter(Boolean).join(' · '), names);
  }, [lost, loaded, songs, title, time, date]);

  // Issue 543: the prep start. Everyone reads it, and only those who may edit can change it.
  const prep = useMemo<PrepHost>(
    () => ({
      ...prepEvent(loaded.name, schedule),
      personId,
      ...(plan.canEdit ? { client: connectPrep(channelId), onStart: (start: number) => setStoredStart({ plan: loaded, start }) } : {}),
    }),
    [loaded, plan.canEdit, schedule, personId, channelId],
  );

  // Issue 543: Undo of a copy into this service. Not wrapped by Apply: the copy is not offered to other services,
  // so taking it back must not be either.
  const copyUndo = useMemo<CopyUndoClient>(
    () => ({
      read: async () => {
        const { getServicePlan } = await loadActions(() => import('@/server-actions/v3/plan/getServicePlan'));
        const result = await getServicePlan(channelId);
        return result.success ? result.plan : null;
      },
      save: async (request) => {
        const { saveField } = await loadActions(() => import('@/server-actions/v3/plan/saveField'));
        return saveField(prepareSaveFieldInput({ columns }, { channelId, ...request }));
      },
      remove: (itemId, baseFields) => deleteActivity({ channelId, itemId, baseFields }),
      restore: (input) => restoreActivity({ channelId, ...input }),
    }),
    [channelId, columns],
  );

  // Issue 309: nothing of a reset joins the Apply list, and what it still offers names activities that are gone.
  const onReset = useCallback(() => {
    apply.dismiss();
    reload();
  }, [apply, reload]);
  const online = useOnline();
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const { reset, followElsewhere } = useReset({
    channelId,
    connect: connectReset,
    enabled: plan.canEdit && !held && !schedule.template,
    offline: !online,
    unsaved: hasDraft || editingItemId !== null,
    onChanged: onReset,
  });

  const onEditingChange = useCallback((id: number | null) => {
    // Only one editor is on screen.
    if (id !== null) otherEditor.current?.close();
    setEditingItemId(id);
  }, []);

  // T12: poll for others' changes and presence while open; a landed change reloads the plan.
  // SPEC 14.9: while the order is being rearranged the toast for someone else's change waits for Done.
  const [reordering, setReordering] = useState(false);
  const awareness = useServiceUpdates({
    channelId,
    activities: plan.activities,
    columns: plan.columns,
    client: held ? HELD_AWARENESS : awarenessClient,
    onRemoteChange: (changes) => {
      reload();
      if (changes.some(({ fieldKey }) => fieldKey === RESET_POINT_FIELD_KEY)) followElsewhere();
    },
    editingItemId,
    loadedAt: plan.loadedAt,
    hold: reordering,
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyItems = useMemo<MenuItem[]>(
    // With a draft open it is saved or discarded first (D5).
    () => [{ id: 'history', label: 'Version history', icon: <ClockIcon aria-hidden="true" className="v3-ic" />, onSelect: () => askToLeave(() => setHistoryOpen(true)) }],
    [],
  );
  // end T12

  // Issue 301: the role picker reads each role's Rock team and saves through the key-role actions. A
  // saved role shows at once and stays until the reloaded plan brings it.
  const roleSource = useMemo(() => connectKeyRoleSource(channelId), [channelId]);
  const [savedRoles, setSavedRoles] = useState<{ plan: ServicePlan; roles: Record<string, Pick<PlanKeyRole, 'value' | 'people'>> } | null>(null);
  const shownPlan = useMemo<ServicePlan>(
    () =>
      savedRoles?.plan === loaded ? { ...plan, keyRoles: plan.keyRoles.map((role) => ({ ...role, ...savedRoles.roles[role.role] })) } : plan,
    [plan, loaded, savedRoles],
  );
  const onChangeRole = useCallback<OnRoleSaved>(
    (role, value, people) => {
      setSavedRoles((was) => ({ plan: loaded, roles: { ...(was?.plan === loaded ? was.roles : {}), [role]: { value, people } } }));
      reload();
    },
    [loaded, reload],
  );

  // T21: Share, Export PDF and the rest of the service actions (each server action authorizes
  // the caller); while reading a running service the menu keeps only what does not edit.
  const api = useMemo(() => {
    const connected = connectServiceActions();
    return held ? { ...connected, listServices: () => NEVER } : connected;
  }, [held]);
  const navigate = useCallback((href: string) => router.push(href), [router]);

  // Issue 670: the day's other services. The Runsheet tab stays the tab for those it can open.
  const serviceHref = useCallback(
    (id: number) => {
      if (entry === 'tab' && services?.some((service) => service.id === id)) return `/runsheet?service=${id}`;
      return `/services/${id}${backHref === '/' ? '?from=home' : ''}`;
    },
    [entry, services, backHref],
  );
  // The whole page, plan included, so that a switch shows it at once.
  const preload = useCallback(
    (href: string) => {
      noteLoadedAhead(href);
      router.prefetch(href, { kind: PrefetchKind.FULL });
    },
    [router],
  );
  // A Save of a service switched away from has ended: the pages read ahead are from before it.
  useEffect(() => onKeptSettled(reload), [reload]);

  return (
    <PersonContext.Provider value={identity?.personId}>
    <ApplyContext.Provider value={apply}>
    <ResetContext.Provider value={reset}>
    <ReorderingContext.Provider value={setReordering}>
    <KeyRoleSourceContext.Provider value={roleSource}>
    <RosterMarkContext.Provider value={rosterMark}>
      <ServiceActionsHost
        plan={plan}
        api={api}
        time={time}
        savedAt={savedAt}
        // Version history is a planner's tool; viewers get Share and Export PDF (J9).
        extraItems={plan.canEdit ? historyItems : undefined}
        readFirst={live.readFirst}
        live={live.phase === 'running'}
        unsaved={hasDraft}
        onAccount={entry === 'tab' ? shell?.openAccount : undefined}
        navigate={navigate}
      >
        {(parts) => {
          const workspace: ServiceWorkspaceProps = {
            plan: shownPlan,
            onChangeRole: plan.canEdit ? onChangeRole : undefined,
            title,
            time,
            date,
            sub,
            globalTime,
            songs,
            actions,
            savedAt,
            entry,
            backHref,
            live,
            services,
            onPickService,
            picked,
            // T12: presence sits in the workspace bar beside the Timeline / Bulk edit switch.
            presence: <PresenceAvatars people={awareness.others} />,
            headerTools: parts.headerTools,
            changes: awareness.changes,
            flash: CHANGE_AWARENESS_ON,
            editing: awareness.editing,
            onEditingChange,
            editOther,
            moreItems: parts.moreItems,
            compare: parts.compare,
            copied: parts.copied,
            copyUndo: plan.canEdit ? copyUndo : undefined,
            // end T12
            // Rico (compare R5): compare's links open a service in the app, at an activity.
            navigate,
            serviceHref,
            preload,
            focusActivityId: openActivityId,
            draft: draftHost,
            notice: lostText === null ? undefined : <LostChangesNote text={lostText} onDelete={removeLost} />,
            onDraftChange,
            prep,
            today,
          };
          // T22 (A16): with the person's identity the workspace also works offline.
          return identity && server ? (
            <OfflineWorkspace
              {...workspace}
              todayServices={services}
              services={editorServices}
              identity={identity}
              server={server}
              flushRef={flushRef}
            />
          ) : (
            <LiveEditingWorkspace workspace={workspace} options={{ plan, save, songs, savedAt, services: editorServices }} flushRef={flushRef} />
          );
        }}
      </ServiceActionsHost>
      {/* T12 */}
      {awareness.toast ? <Toast>{awareness.toast}</Toast> : null}
      <VersionHistory
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        plan={plan}
        client={history}
        onRestored={reload}
        readFirst={live.readFirst}
        putBack={reset?.history}
      />
      {/* end T12 */}
      {reset ? <ResetSheet reset={reset} live={live.phase === 'running'} /> : null}
      {/* Runsheet 542: nothing of it goes through this service's draft, Undo or Apply list. */}
      <OtherEditorMount
        controls={otherEditor}
        identity={draftHost.identity}
        services={EDITOR_SERVICES}
        api={api}
        client={held ? HELD_AWARENESS : awarenessClient}
        running={live.phase === 'running'}
        onDraftChange={onOtherDraftChange}
      />
      <ApplySheet apply={apply} />
    </RosterMarkContext.Provider>
    </KeyRoleSourceContext.Provider>
    </ReorderingContext.Provider>
    </ResetContext.Provider>
    </ApplyContext.Provider>
    </PersonContext.Provider>
  );
}
