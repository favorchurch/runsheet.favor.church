'use client';

import { percent } from './zoomModel';
import { useZoom, type ZoomStore } from './zoomStore';

/**
 * What the workspace bar shows of the table's zoom (issue 351, C5, C21). There is no standing zoom control: the
 * percentage shows only while the table is not at 100%, and tapping it goes back to 100%. With Activity's pin off
 * and Activity out of view, "Pin Activity" shows beside it, so it can be pinned again without scrolling back.
 */
export function ZoomPills({ store }: { store: ZoomStore }) {
  const scale = useZoom(store, (view) => view.scale);
  const away = useZoom(store, (view) => view.away);
  if (scale === 1 && !away) return null;
  return (
    <>
      {away ? (
        <button type="button" className="v3-wsbar-zoom" onClick={() => store.setPinned(true)}>
          Pin Activity
        </button>
      ) : null}
      {scale !== 1 ? (
        <button type="button" className="v3-wsbar-zoom" aria-label={`Zoom ${percent(scale)}. Reset to 100%`} onClick={() => store.setScale(1)}>
          {percent(scale)}
        </button>
      ) : null}
    </>
  );
}
