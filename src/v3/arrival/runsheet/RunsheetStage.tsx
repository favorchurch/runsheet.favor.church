'use client';

import { useParams, useRouter } from 'next/navigation';
import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from 'react';
import { isChannelId } from '@/app/legacy-link/channelId';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { serviceSchedule, servicePhase, serviceWindow } from '@/v3/live-edit/lifecycle';
import { useCampusClock } from '@/v3/live-edit/useCampusClock';
import { CopyStampContext } from '@/v3/offline/copyStamp';
import { whenDeviceClaimed } from '@/v3/offline/OfflineSupport';
import { deleteSavedPlan, keepTabRunsheet, loadSavedPlan, loadTabService, type TabRunsheet } from '@/v3/offline/savedCopies';
import type { CachedPlan, ConfirmedPerson } from '@/v3/offline/types';
import { PageError, type RouteErrorProps } from '@/v3/recovery/ErrorScreens';
import { parseServiceParam } from '@/v3/runsheet-tab/schedule';
import { useShell } from '@/v3/shell/ShellContext';
import { CarryContext, HeldContext, type Carry } from '@/v3/workspace/savedView';
import { useOnline } from '@/v3/workspace/useOnline';
import { RefusedShapes } from '../AccessGate';
import { useAccessCheck, useConfirmedViewer, useRefusedRead, useSavedCopy } from '../home/useSavedCopy';
import { SavedRunsheet } from './SavedRunsheet';

/**
 * 'failed': the fresh read did not answer with the runsheet. 'lost': its answer broke off on the way here.
 * 'threw': the server threw while making it. 'arrived': the runsheet is in, for good.
 */
type Phase = 'waiting' | 'failed' | 'lost' | 'threw' | 'arrived';

interface Stage {
  /** The saved copy is on screen. */
  showing: boolean;
  /** The fresh answer is in: the copy goes. True when it was on screen. */
  arrive: () => boolean;
  /** The fresh read failed. Returns the way back, for when it is read again. */
  fail: () => () => void;
  /** The page threw. With `reset`, which clears its error screen, the answer was lost on the way. Returns as `fail` does. */
  broke: (reset: (() => void) | null) => () => void;
}

const StageContext = createContext<Stage | null>(null);

/** The copy for the Runsheet tab: the service it opened last, on the same campus-local day only. */
async function loadTabCopy(person: ConfirmedPerson): Promise<CachedPlan | null> {
  const last = await loadTabService(person);
  if (!last) return null;
  const query = new URLSearchParams(window.location.search);
  const named = parseServiceParam(query.get('service') ?? undefined) ?? parseServiceParam(query.get('autoService') ?? undefined);
  // An address that names another service is not about the one kept.
  return named !== null && named !== last.channelId ? null : loadSavedPlan(person, last.channelId);
}

/** Whether the copy's service is running by its campus clock. Only the warning comes of it. */
function useRunningByClock(copy: CachedPlan | null): boolean {
  const schedule = copy ? serviceSchedule(copy.plan.name) : null;
  const timeZone = schedule?.timeZone ?? 'Asia/Manila';
  const clock = useCampusClock({ initial: readCampusClock(new Date(), timeZone), timeZone });
  if (!copy || !schedule?.dateKey) return false;
  return servicePhase(schedule.dateKey, serviceWindow(copy.plan.activities, copy.plan.serviceStartMinutes), clock) === 'running';
}

/**
 * A runsheet, above its page's loading boundary (issue 624). It shows the copy kept on this device
 * while the runsheet is read, and hands the screen to the page once that answers. The page and its
 * loading state stay as they are: while the copy shows, the stylesheet hides what follows it.
 */
export function RunsheetStage({ channelId, children }: { /** None on the Runsheet tab. */ channelId?: number; children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('waiting');
  const [carry] = useState<Carry>(() => ({ read: null, taken: null }));
  const load = useCallback(
    (person: ConfirmedPerson) => (channelId === undefined ? loadTabCopy(person) : loadSavedPlan(person, channelId)),
    [channelId],
  );
  const copy = useSavedCopy(load, { enabled: phase !== 'arrived' });
  const running = useRunningByClock(copy);
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  const online = useOnline();
  // The connection was lost since the last read began: that read may never answer, so once online again the copy
  // offers another one. Should it answer after all, the page takes the copy's place as usual.
  const [cut, setCut] = useState(false);
  if (!online && !cut) setCut(true);
  const clearError = useRef<(() => void) | null>(null);
  // A failed read keeps the copy only while the service runs; otherwise today's screen says what happened.
  // An answer lost with the connection keeps it too, also while it is asked for again.
  const showing =
    copy !== null && (phase === 'waiting' || (phase === 'failed' && running) || (phase === 'lost' && (running || cut || retrying)));

  const onScreen = useRef(false);
  onScreen.current = showing;
  const arrive = useCallback(() => {
    const had = onScreen.current;
    if (had) carry.taken = carry.read?.() ?? null;
    onScreen.current = false;
    setPhase('arrived');
    return had;
  }, [carry]);
  const stop = useCallback((how: 'failed' | 'lost' | 'threw') => {
    setPhase((was) => (was === 'arrived' ? was : how));
    return () => {
      setPhase((was) => (was === how ? 'waiting' : was));
      setCut(false);
    };
  }, []);
  const fail = useCallback(() => stop('failed'), [stop]);
  const broke = useCallback(
    (reset: (() => void) | null) => {
      clearError.current = reset;
      const again = stop(reset ? 'lost' : 'threw');
      return () => {
        clearError.current = null;
        again();
      };
    },
    [stop],
  );
  const stage = useMemo(() => ({ showing, arrive, fail, broke }), [showing, arrive, fail, broke]);

  // Offline, a refresh would leave the app for the offline page and take the copy with it, so it stays.
  const retry = () => {
    setCut(!navigator.onLine);
    if (!navigator.onLine) return;
    startRetry(() => {
      router.refresh();
      // Without its reset the page's error screen would stay, whatever the server answers. The phase changes in
      // the same commit, so the copy is not taken down in between.
      clearError.current?.();
      setPhase((was) => (was === 'lost' ? 'waiting' : was));
    });
  };

  return (
    <StageContext.Provider value={stage}>
      <CarryContext.Provider value={carry}>
        {showing ? (
          <>
            <SavedRunsheet
              copy={copy}
              entry={channelId === undefined ? 'tab' : 'link'}
              running={running}
              failed={phase !== 'waiting' || cut}
              retrying={retrying && !cut}
              offline={!online}
              onRetry={retry}
            />
            <span className="v3-rs-next" hidden />
          </>
        ) : null}
        {children}
        {showing ? <span className="v3-rs-end" hidden /> : null}
      </CarryContext.Provider>
    </StageContext.Provider>
  );
}

/** The stage of /services/[channelId]. It is above the segment that names the runsheet, so it starts afresh for each. */
export function ServiceRunsheetStage({ children }: { children: ReactNode }) {
  const asked = useParams<{ channelId?: string }>()?.channelId;
  // An address that is no channel id has no copy (0 names none).
  const channelId = asked && isChannelId(asked) ? Number(asked) : 0;
  return (
    <RunsheetStage key={asked} channelId={channelId}>
      {children}
    </RunsheetStage>
  );
}

const never = () => () => undefined;

export interface RunsheetArrivedProps {
  /** viewerStamp of the request that read this. */
  stamp?: string | null;
  /** ISO time of the read, which tells it from the next one. */
  readAt?: string;
  /** The Runsheet tab's runsheet, to keep for its next open. A service link's workspace keeps its own. */
  keep?: TabRunsheet;
  /** Runsheets the server refused, or that are gone: their copies are deleted. */
  refused?: readonly number[];
  /** The Runsheet tab's list: the runsheets this person can still see. */
  listed?: readonly number[];
  children: ReactNode;
}

/** What a page renders once it has its answer: today's screen, in place of the saved copy. */
export function RunsheetArrived({ stamp, readAt, keep, refused, listed, children }: RunsheetArrivedProps) {
  const stage = useContext(StageContext);
  const arrive = stage?.arrive;
  const mounted = useSyncExternalStore(never, () => true, () => false);
  const [taken, setTaken] = useState(0);
  // Nothing of a refused read starts, no editing either.
  const withheld = useRefusedRead(stamp, readAt);
  useLayoutEffect(() => {
    if (!withheld && arrive?.()) setTaken(1);
  }, [arrive, withheld]);

  const viewer = useConfirmedViewer();
  // With another stamp than this load confirmed, nothing saved before may be shown ahead of fresh data.
  useAccessCheck(stamp, readAt);
  const revoked = useShell()?.revokedBy !== undefined;
  const copyStamp = !revoked && viewer && stamp === viewer.accessStamp ? viewer.accessStamp : undefined;
  useEffect(() => {
    if (!viewer) return;
    void whenDeviceClaimed(viewer.personId).then(async () => {
      for (const channelId of refused ?? []) await deleteSavedPlan(viewer, channelId);
      if (listed) {
        const last = await loadTabService(viewer);
        if (last && !listed.includes(last.channelId)) await deleteSavedPlan(viewer, last.channelId);
      }
      if (keep && copyStamp) await keepTabRunsheet(viewer, copyStamp, keep);
    });
  }, [viewer, copyStamp, keep, refused, listed]);

  // Not while hydrating, which must match the server's HTML: the stylesheet hides it then, and it starts again
  // (the key) once it has taken the saved copy's place.
  if (mounted && stage?.showing) return null;
  if (withheld) return <RefusedShapes />;
  return (
    <CopyStampContext.Provider value={copyStamp}>
      {/* Hydrating behind the copy: what is mounted now is started again below, so it starts nothing yet. */}
      <HeldContext.Provider value={!mounted && Boolean(stage?.showing)}>
        {/* For another person it starts again too: a refresh keeps the workspace, with what the first one typed. */}
        <Fragment key={`${taken}:${viewer?.personId ?? ''}`}>{children}</Fragment>
      </HeldContext.Provider>
    </CopyStampContext.Provider>
  );
}

/**
 * What a page renders when the runsheet could not be read: today's screen, unless a running service's copy stays.
 * It does not stay when the read has another stamp than this load confirmed.
 */
export function RunsheetReadFailed({ stamp, readAt, children }: Pick<RunsheetArrivedProps, 'stamp' | 'readAt'> & { children: ReactNode }) {
  useAccessCheck(stamp, readAt);
  const fail = useContext(StageContext)?.fail;
  useLayoutEffect(() => fail?.(), [fail]);
  return <>{children}</>;
}

/**
 * The error file below a stage: today's screen, unless the copy stays. A digest says that the server threw.
 * Without one the answer broke off on the way, as when the connection drops while the page streams in.
 */
export function RunsheetPageError({ error, reset }: RouteErrorProps) {
  const broke = useContext(StageContext)?.broke;
  useLayoutEffect(() => broke?.(error.digest ? null : reset), [broke, error, reset]);
  return <PageError error={error} reset={reset} />;
}
