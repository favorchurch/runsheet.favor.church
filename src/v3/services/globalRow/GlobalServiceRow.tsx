import { ChevronRightIcon, ClockIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { manilaReference } from '@/lib/v3/home/nextServiceDay';
import { GlobalMark } from '@/v3/global-mark/GlobalMark';
import { DateTile, cx } from '@/v3/ui';
import { dateTileParts, formatEndTimes, serviceRowTitle, type ServiceRowView } from '../model';

/**
 * Issue 543 C: a Global runsheet in a campus's Services list. The same link and date tile as any service,
 * on the navigation colour, with the Global mark and, outside Manila, the Manila start. Its date and time
 * are already on the listed campus's clock (campusClock.ts).
 */
export function GlobalServiceRow({ row, today, pill, flags }: { row: ServiceRowView; today: boolean; pill?: ReactNode; flags?: ReactNode }) {
  const tile = dateTileParts(row.date, today);
  const manila = manilaReference(row.global);
  return (
    <li>
      <Link href={`/services/${row.id}`} className="v3-lrow v3-glb-row v3-gm-ground">
        <span className={cx('v3-svc-dt', today && 'v3-svc-dt-today')}>
          {tile ? <DateTile weekday={tile.weekday} day={tile.day} month={tile.month} label={tile.label} /> : null}
        </span>
        <span className="v3-lrow-main">
          <span className="v3-row-t">{serviceRowTitle(row)}</span>
          {row.meta ? <span className="v3-row-m">{formatEndTimes(row.meta)}</span> : null}
          <span className="v3-glb-line">
            <GlobalMark />
            {pill}
            {manila ? (
              <span className="v3-glb-mnl">
                <ClockIcon aria-hidden="true" className="v3-ic-s" />
                {manila}
              </span>
            ) : null}
            {flags}
          </span>
        </span>
        <ChevronRightIcon aria-hidden="true" className="v3-ic v3-lrow-chev" />
      </Link>
    </li>
  );
}
