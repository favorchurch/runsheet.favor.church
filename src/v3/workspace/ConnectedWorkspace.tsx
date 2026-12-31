'use client';

import { ClockIcon } from '@heroicons/react/24/outline';
import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types';
import { useRouter } from 'next/navigation';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { CampusClock } from '@/lib/runsheetLiveProgress';
import { sendAsMine } from '@/v3/offline/deviceTurn';
import { prepareSaveFieldInput } from '@/lib/v3/plan/clientSave';
import type { PlanKeyRole, ServicePlan } from '@/lib/v3/plan/types';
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
// end T12
// Issue 308: apply this visit's saves to the day's other services.
import { ApplySheet } from '@/v3/apply/ApplySheet';
import { serverApplyClient } from '@/v3/apply/client';
import { ApplyContext, useApplyController } from '@/v3/apply/useApply';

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
    const { searchRockPeople } = await import('@/server-actions/searchRockPeople');
    return (await searchRockPeople(query)).map((person) => ({ id: person.id, name: person.name }));
  },
  searchSongs: async (query) => {
    const { rockSearchSongs } = await import('@/server-actions/rockSearchSongs');
    const result = await rockSearchSongs(query);
    if (!result.success) throw new Error(result.error ?? 'Song search failed.');
    return result.songs.map((song) => ({ id: song.id, title: song.cleanTitle }));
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
  const reload = useCallback(() => {
    if (!dayHeld.current) router.refresh();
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
      const { applySectionChange } = await import('@/server-actions/v3/plan/applySectionChange');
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
    // The new day's service is chosen afresh: the pinned one is not today's any more.
    router.replace('/runsheet', { scroll: false });
  }, [router]);
  const onNewDay = useCallback(() => {
    if (!draftOpen.current) return goToNewDay();
    dayHeld.current = true;
    setDayDue(true);
  }, [goToNewDay]);
  // Saved or discarded: the tab moves on now.
  useEffect(() => {
    if (!dayDue || hasDraft) return;
    dayHeld.current = false;
    setDayDue(false);
    goToNewDay();
  }, [dayDue, hasDraft, goToNewDay]);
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
      if (id !== channelId) pickedService = id;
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
  // as usual, without a navigation.
  useEffect(() => {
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
        const { saveField } = await import('@/server-actions/v3/plan/saveField');
        return saveField(prepareSaveFieldInput({ columns }, { channelId, ...request }));
      }),
    [channelId, columns, apply],
  );
  const server = useMemo(() => {
    if (!identity) return null;
    const bound = apply.wrapServer(createServerBindings({ channelId, columns, refresh: reload }));
    return { ...bound, actions: { ...bound.actions, applySectionChange: sectionChange } };
  }, [identity, channelId, columns, reload, apply, sectionChange]);

  // Runsheet 542: the one Save of a draft. Both routes have the person, so both keep the draft on the device.
  const personId = (identity ?? draftIdentity)?.personId;
  const campus = (identity ?? draftIdentity)?.campus;
  const draftHost = useMemo<DraftHost>(
    () => ({
      identity: personId === undefined || campus === undefined ? null : { personId, campus },
      legacy: legacyChanges(),
      keep: true,
      broughtBack: apply.broughtBack,
      send: apply.wrapDraft(async (input) => {
        const { saveDraft } = await import('@/server-actions/v3/plan/saveDraft');
        return sendAsMine(() => saveDraft(prepareDraftInput({ columns }, input)));
      }),
    }),
    [personId, campus, columns, apply],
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
        const { getServicePlan } = await import('@/server-actions/v3/plan/getServicePlan');
        const result = await getServicePlan(channelId);
        return result.success ? result.plan : null;
      },
      save: async (request) => {
        const { saveField } = await import('@/server-actions/v3/plan/saveField');
        return saveField(prepareSaveFieldInput({ columns }, { channelId, ...request }));
      },
      remove: (itemId, baseFields) => deleteActivity({ channelId, itemId, baseFields }),
      restore: (input) => restoreActivity({ channelId, ...input }),
    }),
    [channelId, columns],
  );

  // T12: poll for others' changes and presence while open; a landed change reloads the plan.
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  // SPEC 14.9: while the order is being rearranged the toast for someone else's change waits for Done.
  const [reordering, setReordering] = useState(false);
  const awareness = useServiceUpdates({
    channelId,
    activities: plan.activities,
    client: held ? HELD_AWARENESS : awarenessClient,
    onRemoteChange: reload,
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
            onEditingChange: setEditingItemId,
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
      />
      {/* end T12 */}
      <ApplySheet apply={apply} />
    </RosterMarkContext.Provider>
    </KeyRoleSourceContext.Provider>
    </ReorderingContext.Provider>
    </ApplyContext.Provider>
    </PersonContext.Provider>
  );
}
