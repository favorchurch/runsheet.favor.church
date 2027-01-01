'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { HomeDay } from '@/lib/v3/home/nextServiceDay';
import { campusToday } from '@/lib/v3/roster/rosterModel';
import { HomeDayScreen } from '@/v3/home/HomeDayScreen';
import { whenDeviceClaimed } from '@/v3/offline/OfflineSupport';
import { loadHome, saveHome } from '@/v3/offline/savedCopies';
import { formatConfirmed } from '@/v3/offline/time';
import type { ConfirmedPerson, SavedHome } from '@/v3/offline/types';
import { useShell } from '@/v3/shell/ShellContext';
import { usePreloadedRunsheets } from './preload/usePreloadedRunsheets';
import { useConfirmedViewer, useRefusedRead, useSavedCopy } from './useSavedCopy';

/** One read of Home, as the page hands it over: already answered, or still on its way. */
export interface HomeRead {
  day: HomeDay | Promise<HomeDay>;
  /** Campus-local clock of the read, for the offline strip. */
  loadedAt?: string;
  campus: RunsheetCampusCode | null;
  /** ISO time of the read. */
  readAt: string;
  /** viewerStamp of the request that made the read. */
  stamp: string | null;
}

/** `own`: the page renders this day itself, so the stage only keeps it on the device. */
type Delivery = HomeRead & { own: boolean };

interface Stage {
  /** The stage has Home on screen, so the page and its loading state render nothing. */
  showing: boolean;
  deliver: (delivery: Delivery) => () => void;
}

const StageContext = createContext<Stage | null>(null);

const never = () => () => undefined;

/** The stage, and whether it shows Home. Never during hydration, which must match the server's HTML. */
export function useHomeStage(): { deliver: Stage['deliver'] | undefined; staged: boolean } {
  const stage = useContext(StageContext);
  const mounted = useSyncExternalStore(never, () => true, () => false);
  return { deliver: stage?.deliver, staged: mounted && Boolean(stage?.showing) };
}

export const isPending = (day: HomeRead['day']): day is Promise<HomeDay> => 'then' in day;

const READ_FAILED: HomeDay = { state: 'error', campusName: '' };
/** Answers by the read that gave them, so a page restored from the router's memory shows at once. */
const answers = new WeakMap<Promise<HomeDay>, HomeDay>();

/** The day a read gave, or null while it is still on its way. */
export function useAnswer(read: HomeRead['day'] | undefined): HomeDay | null {
  const [, setAnswered] = useState(0);
  useEffect(() => {
    if (!read || !isPending(read)) return;
    let live = true;
    const answer = (day: HomeDay) => {
      answers.set(read, day);
      if (live) setAnswered((n) => n + 1);
    };
    read.then(answer, () => answer(READ_FAILED));
    return () => {
      live = false;
    };
  }, [read]);
  if (!read) return null;
  return isPending(read) ? (answers.get(read) ?? null) : read;
}

/** The saved Home, unless its service day is already past on that campus. */
async function loadUsableHome(person: ConfirmedPerson): Promise<SavedHome | null> {
  const copy = await loadHome(person);
  if (!copy || (copy.day.state === 'ready' && copy.day.date < campusToday(copy.campus))) return null;
  return copy;
}

interface View {
  day: HomeDay;
  campus: RunsheetCampusCode | null;
  loadedAt?: string;
  /** Set while the day is the saved copy. */
  saved?: { time: string; failed: boolean };
}

function StagedHome({ day, campus, loadedAt, saved }: View) {
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  // Offline, a refresh would leave the app for the offline page and take the saved Home with it.
  const retry = () => {
    if (navigator.onLine) startRetry(() => router.refresh());
  };
  return (
    <HomeDayScreen
      day={day}
      campus={campus}
      loadedAt={loadedAt}
      onReload={retry}
      saved={saved ? { ...saved, retrying, onRetry: retry } : undefined}
    />
  );
}

/**
 * Home, above the page's loading boundary (issue 624). It shows the copy kept on this device while
 * the current day is read, then that day in the same elements, so scroll and focus stay where they
 * are. It also keeps each day that arrives for the next visit. With nothing to show it renders
 * nothing, and the page or its loading state shows.
 */
export function HomeStage({ children }: { children: ReactNode }) {
  const onHome = usePathname() === '/';
  const viewer = useConfirmedViewer();
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const newest = useRef<string | undefined>(undefined);
  const deliver = useCallback((next: Delivery) => {
    newest.current = next.readAt;
    setDelivery(next);
    return () => setDelivery((current) => (current === next ? null : current));
  }, []);

  const answer = useAnswer(delivery?.day);
  // The stamp covers the person and what they may see. A read with another stamp than this load confirmed is
  // newer only once HomeArrival has said so (revokedBy); until then it is not shown.
  const shell = useShell();
  // Then every saved copy is gone for this load.
  const revoked = shell?.revokedBy !== undefined;
  const refused = useRefusedRead(delivery?.stamp, delivery?.readAt, onHome, newest);
  const theirs = revoked ? !refused : !viewer || delivery?.stamp === viewer.accessStamp;
  // The last day that arrived stays while the next read is under way, until Home is left. An error does
  // not: a new read after it shows the saved copy loading again. Nor does a day with another stamp than
  // this load's and that read's.
  const [last, setLast] = useState<(Delivery & { day: HomeDay }) | null>(null);
  const arrived = onHome && delivery && answer && theirs ? { ...delivery, day: answer } : null;
  if (arrived && (last?.day !== arrived.day || last.stamp !== arrived.stamp)) setLast(arrived);
  if (!onHome && last) setLast(null);
  const stays =
    last && last.day.state !== 'error' && !revoked && viewer && last.stamp === viewer.accessStamp && (!delivery || delivery.stamp === last.stamp);
  const fresh = onHome ? (arrived ?? (stays ? last : null)) : null;

  const saved = useSavedCopy(loadUsableHome, { enabled: onHome, revision: delivery });

  useEffect(() => {
    if (revoked || !viewer || !delivery || !answer || answer.state === 'error' || delivery.stamp !== viewer.accessStamp) return;
    const home = { day: answer, campus: delivery.campus, readAt: delivery.readAt };
    void whenDeviceClaimed(viewer.personId).then(() => saveHome(viewer, home));
  }, [viewer, delivery, answer, revoked]);

  // Only a day that has just been read by this person: never the saved one, nor the last while a read is under way.
  usePreloadedRunsheets(arrived && arrived.stamp === viewer?.accessStamp ? arrived.day : null, revoked ? null : viewer);

  let view: View | null = null;
  if (onHome && !delivery?.own) {
    if (fresh && (fresh.day.state !== 'error' || !saved)) {
      view = { day: fresh.day, campus: fresh.campus, loadedAt: fresh.loadedAt };
    } else if (saved) {
      const time = formatConfirmed(saved.readAt);
      view = { day: saved.day, campus: saved.campus, loadedAt: time, saved: { time, failed: Boolean(fresh) } };
    }
  }

  const showing = view !== null;
  const stage = useMemo(() => ({ showing, deliver }), [showing, deliver]);
  return (
    <StageContext.Provider value={stage}>
      {view ? <StagedHome {...view} /> : null}
      {children}
    </StageContext.Provider>
  );
}
