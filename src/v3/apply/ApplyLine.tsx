'use client';

import { XMarkIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect } from 'react';
import { IconButton } from '@/v3/ui';
import { targetName, type ApplyController } from './controller';
import { useApplySnapshot } from './useApply';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "today" for the campus's own date, else "on Dec 20". */
export function dayWords(dateKey: string | null | undefined, today: string | undefined): string {
  if (!dateKey || !today || dateKey === today) return 'today';
  const [, month, day] = dateKey.split('-').map(Number);
  return `on ${MONTHS[month - 1]} ${day}`;
}

/** The one line under the workspace bar, inside the sticky header. Nothing until there is something to offer. */
export function ApplyLine({ apply, day }: { apply: ApplyController; day: string }) {
  const { rows, targets } = useApplySnapshot(apply);
  // The line's and the sheet's styles load with editing, ahead of the first save.
  useEffect(() => {
    import('./styles').catch(() => undefined);
  }, []);
  const opener = useCallback(
    (button: HTMLButtonElement | null) => {
      apply.opener.current = button;
    },
    [apply],
  );

  const wanting = targets.filter((target) => rows.some((row) => !row.done.has(target.channelId)));
  if (wanting.length === 0) return null;
  const count = rows.filter((row) => targets.some((target) => !row.done.has(target.channelId))).length;
  const others = wanting.length === 1 ? `the ${targetName(wanting[0])} service` : `the ${wanting.length} other services`;

  return (
    <div className="v3-ap-line">
      <p role="status">
        Apply<span className="v3-ap-long">{count === 1 ? ' this change' : ' these changes'}</span> to {others} {day}?
      </p>
      <button ref={opener} type="button" className="v3-ap-rev" aria-haspopup="dialog" onClick={apply.open}>
        Review
      </button>
      <span className="v3-ap-gap" />
      <IconButton label="Dismiss" icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} onClick={() => apply.dismiss()} />
    </div>
  );
}
