'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, useTransition, type ReactNode } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { HomeDay } from '@/lib/v3/home/nextServiceDay';
import { campusTimeZone, campusToday } from '@/lib/v3/roster/rosterModel';
import { HomeDayScreen } from '@/v3/home/HomeDayScreen';
import { whenDeviceClaimed } from '@/v3/offline/OfflineSupport';
import { loadHome, saveHome } from '@/v3/offline/savedCopies';
import type { ConfirmedPerson, SavedHome } from '@/v3/offline/types';
import { savedTimeLabel, useConfirmedViewer, useSavedCopy } from './useSavedCopy';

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

function useAnswer(read: HomeRead['day'] | undefined): HomeDay | null {
  const [, setAnswered] = useState(0);
  useEffect(() => {
    if (!read || !isPending(read) || answers.has(read)) return;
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
  const retry = () => startRetry(() => router.refresh());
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
  const deliver = useCallback((next: Delivery) => {
    setDelivery(next);
    return () => setDelivery((current) => (current === next ? null : current));
  }, []);

  const answer = useAnswer(delivery?.day);
  // The last day that arrived stays while the next read is under way, until Home is left.
  const [last, setLast] = useState<(Delivery & { day: HomeDay }) | null>(null);
  const arrived = onHome && delivery && answer ? { ...delivery, day: answer } : null;
  if (arrived && (last?.day !== arrived.day || last.stamp !== arrived.stamp)) setLast(arrived);
  if (!onHome && last) setLast(null);
  const fresh = onHome ? (arrived ?? last) : null;

  const saved = useSavedCopy(loadUsableHome, { enabled: onHome, revision: delivery });
  // A read made with other access than this load confirmed takes the copy off the screen.
  const stamp = (delivery ?? fresh)?.stamp;
  const copy = stamp === undefined || stamp === viewer?.accessStamp ? saved : null;

  useEffect(() => {
    if (!viewer || !delivery || !answer || answer.state === 'error' || delivery.stamp !== viewer.accessStamp) return;
    const home = { day: answer, campus: delivery.campus, readAt: delivery.readAt };
    void whenDeviceClaimed(viewer.personId).then(() => saveHome(viewer, home));
  }, [viewer, delivery, answer]);

  let view: View | null = null;
  if (onHome && !delivery?.own) {
    if (fresh && (fresh.day.state !== 'error' || !copy)) {
      view = { day: fresh.day, campus: fresh.campus, loadedAt: fresh.loadedAt };
    } else if (copy) {
      const time = savedTimeLabel(copy.readAt, campusTimeZone(copy.campus));
      view = { day: copy.day, campus: copy.campus, loadedAt: time, saved: { time, failed: Boolean(fresh) } };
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
