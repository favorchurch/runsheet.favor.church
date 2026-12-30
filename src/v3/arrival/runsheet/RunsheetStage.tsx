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
import { parseServiceParam } from '@/v3/runsheet-tab/schedule';
import { useShell } from '@/v3/shell/ShellContext';
import { CarryContext, HeldContext, type Carry } from '@/v3/workspace/savedView';
import { useAccessCheck, useConfirmedViewer, useSavedCopy } from '../home/useSavedCopy';
import { SavedRunsheet } from './SavedRunsheet';

/** 'failed': the fresh read did not answer with the runsheet. 'arrived': it did, for good. */
type Phase = 'waiting' | 'failed' | 'arrived';

interface Stage {
  /** The saved copy is on screen. */
  showing: boolean;
  /** The fresh answer is in: the copy goes. True when it was on screen. */
  arrive: () => boolean;
  /** The fresh read failed. Returns the way back, for when it is read again. */
  fail: () => () => void;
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
  // A failed read keeps the copy only while the service runs; otherwise today's screen says what happened.
  const showing = copy !== null && (phase === 'waiting' || (phase === 'failed' && running));

  const onScreen = useRef(false);
  onScreen.current = showing;
  const arrive = useCallback(() => {
    const had = onScreen.current;
    if (had) carry.taken = carry.read?.() ?? null;
    onScreen.current = false;
    setPhase('arrived');
    return had;
  }, [carry]);
  const fail = useCallback(() => {
    setPhase((was) => (was === 'arrived' ? was : 'failed'));
    return () => setPhase((was) => (was === 'failed' ? 'waiting' : was));
  }, []);
  const stage = useMemo(() => ({ showing, arrive, fail }), [showing, arrive, fail]);

  // Offline, a refresh would leave the app for the offline page and take the copy with it, so it says why.
  const [offline, setOffline] = useState(false);
  const retry = () => {
    if (navigator.onLine) startRetry(() => router.refresh());
    else setOffline(true);
  };
  useEffect(() => {
    if (!offline) return;
    const back = () => setOffline(false);
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [offline]);

  return (
    <StageContext.Provider value={stage}>
      <CarryContext.Provider value={carry}>
        {showing ? (
          <>
            <SavedRunsheet
              copy={copy}
              entry={channelId === undefined ? 'tab' : 'link'}
              running={running}
              failed={phase === 'failed'}
              retrying={retrying}
              offline={offline}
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
  /** viewerStamp of the request that read this, when it read a runsheet. */
  stamp?: string | null;
  /** The Runsheet tab's runsheet, to keep for its next open. A service link's workspace keeps its own. */
  keep?: TabRunsheet;
  /** Runsheets the server refused, or that are gone: their copies are deleted. */
  refused?: readonly number[];
  /** The Runsheet tab's list: the runsheets this person can still see. */
  listed?: readonly number[];
  children: ReactNode;
}

/** What a page renders once it has its answer: today's screen, in place of the saved copy. */
export function RunsheetArrived({ stamp, keep, refused, listed, children }: RunsheetArrivedProps) {
  const stage = useContext(StageContext);
  const arrive = stage?.arrive;
  const mounted = useSyncExternalStore(never, () => true, () => false);
  const [taken, setTaken] = useState(0);
  useLayoutEffect(() => {
    if (arrive?.()) setTaken(1);
  }, [arrive]);

  const viewer = useConfirmedViewer();
  // Read with other access than this load confirmed: nothing of it, nor of anything saved before, may be
  // shown ahead of fresh data.
  useAccessCheck(stamp);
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
  return (
    <CopyStampContext.Provider value={copyStamp}>
      {/* Hydrating behind the copy: what is mounted now is started again below, so it starts nothing yet. */}
      <HeldContext.Provider value={!mounted && Boolean(stage?.showing)}>
        <Fragment key={taken}>{children}</Fragment>
      </HeldContext.Provider>
    </CopyStampContext.Provider>
  );
}

/** What a page renders when the runsheet could not be read: today's screen, unless a running service's copy stays. */
export function RunsheetReadFailed({ children }: { children: ReactNode }) {
  const fail = useContext(StageContext)?.fail;
  useLayoutEffect(() => fail?.(), [fail]);
  return <>{children}</>;
}
