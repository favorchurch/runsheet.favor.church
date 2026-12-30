'use client';

import { usePathname } from 'next/navigation';
import { useLayoutEffect, useState } from 'react';
import { ArrivalSkeleton } from '@/v3/arrival/skeleton/ArrivalSkeleton';
import { HomeSkeleton } from '@/v3/arrival/skeleton/HomeSkeleton';
import { arrivalPage } from '@/v3/arrival/skeleton/page';
import { HomeDayScreen } from '@/v3/home/HomeDayScreen';
import { isPending, useAnswer, useHomeStage, type HomeRead } from './HomeStage';
import { useAccessCheck } from './useSavedCopy';

/**
 * What the Home page renders. A day already in hand, with no saved Home on screen, is rendered here,
 * on the server too, and stays here: a later read replaces it in place. Otherwise the read goes to
 * the stage, which shows it.
 */
export function HomeArrival({ day, loadedAt, campus, readAt, stamp, loadAhead }: HomeRead) {
  const { deliver, staged } = useHomeStage();
  // Checked here, where the read arrives in the same commit as the access its load confirmed. The stage
  // still holds the read before it for a moment after a refresh, which would look like a change.
  useAccessCheck(stamp);
  const [own] = useState(() => !isPending(day) && !staged);
  useLayoutEffect(() => deliver?.({ day, loadedAt, campus, readAt, stamp, loadAhead, own }), [deliver, day, loadedAt, campus, readAt, stamp, loadAhead, own]);

  const answer = useAnswer(own ? day : undefined);
  const [held, setHeld] = useState(answer);
  if (answer && answer !== held) setHeld(answer);
  const shown = answer ?? held;

  if (own && shown) return <HomeDayScreen day={shown} loadedAt={loadedAt} campus={campus} />;
  return staged ? null : <HomeSkeleton />;
}

/**
 * Home's loading state: the skeleton, unless the saved Home is already up. Next shows it for any page below
 * too, while that page's own loading state has not arrived: then it is the shapes of that page (issue 644).
 */
export function HomeWaiting() {
  const path = arrivalPage(usePathname() ?? '/');
  return useHomeStage().staged ? null : <ArrivalSkeleton path={path} />;
}
