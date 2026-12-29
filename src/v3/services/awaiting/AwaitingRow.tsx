import { ClockIcon, PlusIcon } from '@heroicons/react/24/outline';
import type { ReactNode } from 'react';
import { manilaReference } from '@/lib/v3/home/nextServiceDay';
import { GlobalMark } from '@/v3/global-mark/GlobalMark';
import { DateTile, cx } from '@/v3/ui';
import { dateTileParts, formatShortDate, lacksTime, serviceRowTitle, type ServiceRowView } from '../model';
import { NoRunsheetMark } from './NoRunsheetMark';

/**
 * Issue 625: an event with no runsheet yet, among the services. It opens nothing and stands back behind them.
 * With `onCreate` the whole row is the button that starts the runsheet, with the plus at the right, as in the
 * Global list. Without, it is for reading only. A Global one keeps the dark row and the mark of a Global runsheet.
 */
export function AwaitingRow({
  row,
  today,
  pill,
  flags,
  onCreate,
}: {
  row: ServiceRowView;
  today: boolean;
  pill?: ReactNode;
  flags?: ReactNode;
  onCreate?: () => void;
}) {
  const tile = dateTileParts(row.date, today);
  const manila = manilaReference(row.global);
  const look = cx('v3-lrow v3-aw-row', row.global && 'v3-glb-row v3-gm-ground');
  const content = (
    <>
      <span className={cx('v3-svc-dt', today && 'v3-svc-dt-today')}>
        {tile ? <DateTile weekday={tile.weekday} day={tile.day} month={tile.month} label={tile.label} /> : null}
      </span>
      <span className="v3-lrow-main">
        <span className="v3-row-t">{serviceRowTitle(row)}</span>
        <span className="v3-glb-line">
          {row.global ? <GlobalMark /> : null}
          {pill}
          <NoRunsheetMark />
          {manila ? (
            <span className="v3-glb-mnl">
              <ClockIcon aria-hidden="true" className="v3-ic-s" />
              {manila}
            </span>
          ) : null}
          {lacksTime(row) ? <span className="v3-aw-note">Time not set in Rock</span> : null}
          {flags}
        </span>
      </span>
    </>
  );
  return (
    <li>
      {onCreate ? (
        <button
          type="button"
          className={cx(look, 'v3-aw-make')}
          aria-label={`Create runsheet for ${serviceRowTitle(row)}${row.date ? `, ${formatShortDate(row.date)}` : ''}`}
          onClick={onCreate}
        >
          {content}
          <PlusIcon aria-hidden="true" className="v3-ic v3-lrow-chev" />
        </button>
      ) : (
        <div className={look}>{content}</div>
      )}
    </li>
  );
}
