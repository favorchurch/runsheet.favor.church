'use client';

import { useLayoutEffect, useState } from 'react';
import { HomeSkeleton } from '@/v3/arrival/skeleton/HomeSkeleton';
import { HomeDayScreen } from '@/v3/home/HomeDayScreen';
import { isPending, useHomeStage, type HomeRead } from './HomeStage';

/**
 * What the Home page renders. A day already in hand, with no saved Home on screen, is rendered here,
 * on the server too. Otherwise the read goes to the stage, which shows it in place.
 */
export function HomeArrival({ day, loadedAt, campus, readAt, stamp }: HomeRead) {
  const { deliver, staged } = useHomeStage();
  const [arrivedStaged] = useState(staged);
  const own = !isPending(day) && !arrivedStaged;
  useLayoutEffect(() => deliver?.({ day, loadedAt, campus, readAt, stamp, own }), [deliver, day, loadedAt, campus, readAt, stamp, own]);
  if (own && !isPending(day)) return <HomeDayScreen day={day} loadedAt={loadedAt} campus={campus} />;
  return staged ? null : <HomeSkeleton />;
}

/** Home's loading state: the skeleton, unless the saved Home is already up. */
export function HomeWaiting() {
  return useHomeStage().staged ? null : <HomeSkeleton />;
}
