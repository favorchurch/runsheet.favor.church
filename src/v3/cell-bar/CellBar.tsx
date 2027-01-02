'use client';

import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { forwardRef, type ReactNode } from 'react';
import { cx } from '@/v3/ui';
import { usePress } from './press';

export type CellBarMove = 'prev' | 'next' | 'down' | 'done';

export interface CellBarProps {
  /** Column name, e.g. "Lighting". */
  column: string;
  /** "Changed", "Not saved", or empty for a stored value. */
  state: string;
  stateTone?: 'pending' | 'bad' | null;
  /** Activity name, e.g. "Fast Songs". */
  activity: string;
  /** Pixels from the bottom of the layout viewport: the top of the on-screen keyboard. */
  bottom: number;
  /** The tools for the selected words (issue 671 G): they take the place of the name and the arrows. Null without words. */
  wordTools?: ReactNode;
  onMove: (move: CellBarMove) => void;
}

/**
 * The 52px cell bar on top of the on-screen keyboard (SPEC 13.5): the column and its save state, the
 * activity, then Previous cell, Next cell, Same column next activity and Done, which hides the
 * keyboard. Navigation only: the text is edited in the cell. Positioned from the visual viewport.
 * With words selected in a text cell, the tools for them show in its place, and Done stays.
 */
export const CellBar = forwardRef<HTMLDivElement, CellBarProps>(function CellBar({ column, state, stateTone, activity, bottom, wordTools, onMove }, ref) {
  const press = usePress();
  const button = (move: CellBarMove, label: string, content: ReactNode, className?: string) => (
    <button type="button" className={className} aria-label={label} {...press(() => onMove(move))}>
      {content}
    </button>
  );
  return (
    <div ref={ref} className="v3-cb-layer" style={{ bottom }}>
      <div className="v3-cb" role="toolbar" aria-label="Cell navigation">
        {wordTools ? wordTools : (
          <>
            <div className="v3-cb-l">
              <span className="v3-cb-c">
                {column}
                <span className={cx('v3-cb-s', stateTone && `v3-cb-s-${stateTone}`)} role="status">
                  {state ? ` · ${state}` : ''}
                </span>
              </span>
              <span className="v3-cb-r">{activity}</span>
            </div>
            {button('prev', 'Previous cell', <ChevronLeftIcon aria-hidden="true" className="v3-ic" />)}
            {button('next', 'Next cell', <ChevronRightIcon aria-hidden="true" className="v3-ic" />)}
            {button('down', 'Same column, next activity', <ChevronDownIcon aria-hidden="true" className="v3-ic" />)}
          </>
        )}
        {button('done', 'Hide keyboard', 'Done', 'v3-cb-done')}
      </div>
    </div>
  );
});
