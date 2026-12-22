'use client';

import { useZoom, type ZoomStore } from './zoomStore';

/**
 * The pin in Activity's header (issue 351, C20): on by default, Activity stays while the other columns scroll;
 * off, it scrolls away with them. The header row stays pinned either way. It works at 100% and for viewers.
 * Zoomed in it keeps its 100% size (C21, the stylesheet reads --v3-bk-pin-zoom); zoomed out it shrinks with the
 * table (L3).
 */
export function PinToggle({ store }: { store: ZoomStore }) {
  const pinned = useZoom(store, (view) => view.pinned);
  return (
    <button
      type="button"
      className="v3-bk-pin"
      aria-pressed={pinned}
      aria-label="Pin the Activity column"
      title={pinned ? 'Activity column is pinned. Click to let it scroll away.' : 'Pin the Activity column'}
      // A press must not take focus out of the cell being edited, as the bar's buttons do not.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => store.setPinned(!pinned)}
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 17v5" />
        <path
          d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"
          fill={pinned ? 'currentColor' : 'none'}
        />
        {pinned ? null : <path d="M3 3l18 18" />}
      </svg>
    </button>
  );
}
