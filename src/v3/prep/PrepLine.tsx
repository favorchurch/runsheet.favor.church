'use client';

import { PencilSquareIcon } from '@heroicons/react/24/outline';
import { leadWords, prepDay, shownClock, type PrepTimes } from './model';

/**
 * "Prep starts 8:00 AM, 1 hr before 9:00 AM" (issue 543, part D): above the activities, and in the Table's bottom
 * bar from 900 (`bar`). `onPress` only for someone who may change it now: else it is plain text.
 */
export function PrepLine({ start, times, onPress, bar = false }: { start: number; times: PrepTimes; onPress?: () => void; bar?: boolean }) {
  const day = prepDay(start, times);
  const lead = leadWords(start, times);
  const time = (
    <>
      <span>{times.event === null ? 'Starts' : 'Prep starts'}</span> <b>{shownClock(start, times)}</b>
    </>
  );
  return (
    <div className={bar ? 'v3-prep v3-prep-bar' : 'v3-prep'}>
      {onPress ? (
        <button type="button" className="v3-prep-b" aria-haspopup="dialog" onClick={onPress}>
          {time}
          <PencilSquareIcon aria-hidden="true" className="v3-ic-s" />
        </button>
      ) : (
        <span>{time}</span>
      )}
      {lead ? (
        <span className="v3-prep-r">
          {day ? <span className="v3-prep-day">on {day}</span> : null}
          <span className="v3-prep-lead">
            {day ? ', ' : ''}
            {lead}
          </span>
        </span>
      ) : null}
    </div>
  );
}
