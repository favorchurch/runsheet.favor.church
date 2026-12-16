'use client';

import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef } from 'react';
import { cx, IconButton } from '@/v3/ui';
import { uiMotion } from '@/v3/ui/uiMotion';
import { dateParts, longDate, MARKER, monthCells, monthLabel, serviceName, STATUS_WORD, type MyAssignment } from './model';

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export interface MonthGridProps {
  month: string;
  today: string;
  assignments: MyAssignment[];
  /** The tapped day, or null. */
  selected: string | null;
  onSelect: (day: string | null) => void;
  onMonth: (delta: -1 | 1) => void;
  canPrev: boolean;
  canNext: boolean;
}

/**
 * Month grid (SPEC section 6, Roster): one marker per assignment, solid confirmed, hollow needs
 * response, grey declined, with the legend in words. A marked day is a toggle that filters the list.
 */
export function MonthGrid({ month, today, assignments, selected, onSelect, onMonth, canPrev, canNext }: MonthGridProps) {
  const label = monthLabel(month);
  const grid = useRef<HTMLDivElement>(null);
  const shown = useRef(month);
  // C14: the month grid fades in when the arrows change the month. No travel, and none at all in reduced motion.
  useEffect(() => {
    if (shown.current === month) return;
    shown.current = month;
    if (uiMotion.mode !== 'reduced') uiMotion.animate(grid.current, [{ opacity: 0 }, { opacity: 1 }], 'effects');
  }, [month]);
  return (
    <div className="v3-month">
      <div className="v3-month-h">
        <IconButton
          className="v3-month-nav"
          label="Previous month"
          icon={<ChevronLeftIcon aria-hidden="true" className="v3-ic" />}
          disabled={!canPrev}
          onClick={() => onMonth(-1)}
        />
        <span className="v3-month-t" aria-live="polite">
          {label}
        </span>
        <IconButton
          className="v3-month-nav"
          label="Next month"
          icon={<ChevronRightIcon aria-hidden="true" className="v3-ic" />}
          disabled={!canNext}
          onClick={() => onMonth(1)}
        />
      </div>
      <div ref={grid} className="v3-cal" role="group" aria-label={label}>
        {WEEKDAY_LETTERS.map((w, i) => (
          <span key={i} className="v3-cal-wd" aria-hidden="true">
            {w}
          </span>
        ))}
        {monthCells(month).map((day, i) => {
          if (!day) return <span key={`pad-${i}`} aria-hidden="true" />;
          const items = assignments.filter((a) => a.date === day);
          const n = dateParts(day).day;
          const marks = (
            <span className="v3-cal-mk" aria-hidden="true">
              {items.map((a) => (
                <i key={a.attendanceId} className={`v3-mk-${MARKER[a.status]}`} />
              ))}
            </span>
          );
          const cls = cx('v3-cal-day', day === today && 'v3-cal-today');
          if (!items.length) {
            return (
              <span key={day} className={cls} aria-hidden="true">
                <span className="v3-cal-n">{n}</span>
                {marks}
              </span>
            );
          }
          const what = items.map((a) => `${serviceName(a)}, ${STATUS_WORD[a.status].toLowerCase()}`).join('; ');
          return (
            <button
              key={day}
              type="button"
              className={cls}
              aria-pressed={selected === day}
              aria-label={`${day === today ? 'Today, ' : ''}${longDate(day)}: ${what}`}
              onClick={() => onSelect(selected === day ? null : day)}
            >
              <span className="v3-cal-n">{n}</span>
              {marks}
            </button>
          );
        })}
      </div>
      <p className="v3-legend">
        <span>
          <i className="v3-mk-solid" aria-hidden="true" />
          Confirmed
        </span>
        <span>
          <i className="v3-mk-hollow" aria-hidden="true" />
          Needs response
        </span>
        <span>
          <i className="v3-mk-grey" aria-hidden="true" />
          Declined
        </span>
      </p>
    </div>
  );
}
