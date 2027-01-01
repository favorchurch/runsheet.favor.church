'use client';

import { ArrowPathIcon, CheckIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { compactTime } from './compareModel';
import type { CompareSet } from './useCompareSet';

/**
 * The same-day toggles: "9AM with [11AM] [4PM]". Pressed is in compare, with a check. The workspace
 * shows these in its second bar in Cards; the Table has the day's tabs there (issue 670). A Global event is offered
 * events of other days too (issue 601), so the group does not say "same day" there.
 */
export function CompareToggles({ set, className }: { set: CompareSet; className?: string }) {
  return (
    <div className={className ? 'v3-cmp-quick ' + className : 'v3-cmp-quick'} role="group" aria-label={set.self.campus ? 'Services on the same day' : 'Services and events to compare with'}>
      <span className="v3-cmp-quick-l">
        <b>{compactTime(set.self.time)}</b> with
      </span>
      {set.toggles.map((t) => (
        <button
          key={t.service.channelId}
          type="button"
          className="v3-cmp-qt"
          aria-pressed={t.on}
          aria-disabled={t.blocked || undefined}
          data-state={t.state}
          title={t.reason}
          aria-label={t.name}
          onClick={() => {
            if (!t.blocked) set.toggle(t.service.channelId);
          }}
        >
          {t.state === 'loading' ? (
            <ArrowPathIcon aria-hidden="true" />
          ) : t.state === 'failed' ? (
            <ExclamationTriangleIcon aria-hidden="true" />
          ) : (
            <CheckIcon aria-hidden="true" />
          )}
          {t.text}
        </button>
      ))}
    </div>
  );
}