'use client';

import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { forwardRef, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { cx } from '@/v3/ui';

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
  onMove: (move: CellBarMove) => void;
}

// The cell keeps focus (and the keyboard stays up) while a bar button is pressed.
const keepFocus = (event: ReactPointerEvent | ReactMouseEvent) => event.preventDefault();
/** A click this soon after a touch press is the same press: WebKit sends none once pointerdown is held. */
const TOUCH_CLICK_MS = 800;

/**
 * The click of a touch press is hit-tested after its release, and Done takes the bar away at the release: that
 * click would land on what is underneath, such as a tab of the tab bar. It goes nowhere instead. A new press is
 * its own, and so is a click when the browser sends none for this one (WebKit).
 */
function swallowClick() {
  const stop = (event: Event) => {
    event.preventDefault();
    // Before the document's own listeners: the leave guard reads a link's click there.
    event.stopPropagation();
    off();
  };
  const off = () => {
    window.clearTimeout(timer);
    window.removeEventListener('click', stop, true);
    window.removeEventListener('pointerdown', off, true);
  };
  const timer = window.setTimeout(off, TOUCH_CLICK_MS);
  window.addEventListener('click', stop, true);
  window.addEventListener('pointerdown', off, true);
}

/**
 * The 52px cell bar on top of the on-screen keyboard (SPEC 13.5): the column and its save state, the
 * activity, then Previous cell, Next cell, Same column next activity and Done, which hides the
 * keyboard. Navigation only: the text is edited in the cell. Positioned from the visual viewport.
 */
export const CellBar = forwardRef<HTMLDivElement, CellBarProps>(function CellBar({ column, state, stateTone, activity, bottom, onMove }, ref) {
  // Holding pointerdown keeps the keyboard up, but then iOS Safari sends no click for a tap: a touch
  // press moves on its release, and the click some browsers still send after it is skipped.
  const touchedAt = useRef(-Infinity);
  const button = (move: CellBarMove, label: string, content: ReactNode, className?: string) => (
    <button
      type="button"
      className={className}
      aria-label={label}
      onPointerDown={keepFocus}
      onMouseDown={keepFocus}
      onPointerUp={(event) => {
        if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
        touchedAt.current = Date.now();
        swallowClick();
        onMove(move);
      }}
      onClick={() => {
        if (Date.now() - touchedAt.current >= TOUCH_CLICK_MS) onMove(move);
      }}
    >
      {content}
    </button>
  );
  return (
    <div ref={ref} className="v3-cb-layer" style={{ bottom }}>
      <div className="v3-cb" role="toolbar" aria-label="Cell navigation">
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
        {button('done', 'Hide keyboard', 'Done', 'v3-cb-done')}
      </div>
    </div>
  );
});
