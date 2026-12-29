import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { AvatarPhoto } from './AvatarPhoto';

/** Page title: the only h1 per screen and one of the two Favorvetica uses. */
export function PageTitle({ children, className, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h1 {...rest} className={cx('v3-page-title', className)}>
      {children}
    </h1>
  );
}

/** Date tile: weekday, Favorvetica day numeral, month. */
export function DateTile({
  weekday,
  day,
  month,
  label,
}: {
  weekday: string;
  day: ReactNode;
  month: string;
  /** Full date for assistive tech, e.g. "Sunday 13 December". */
  label: string;
}) {
  return (
    <span className="v3-dt" aria-label={label} role="img">
      <span className={cx('v3-dt-w', /^sat/i.test(weekday) && 'v3-dt-sat', /^sun/i.test(weekday) && 'v3-dt-sun')} aria-hidden="true">
        {weekday}
      </span>
      <span className="v3-date-num" aria-hidden="true">
        {day}
      </span>
      <span className="v3-dt-mo" aria-hidden="true">
        {month}
      </span>
    </span>
  );
}

export function Avatar({ initials, name, small = false, photo }: { initials: string; name: string; small?: boolean; photo?: string }) {
  return (
    <span className={cx('v3-avatar', small && 'v3-avatar-s', photo && 'v3-photo-host')} role="img" aria-label={name} title={name}>
      <span aria-hidden="true">{initials}</span>
      {photo ? <AvatarPhoto src={photo} /> : null}
    </span>
  );
}

export function SkipLink({ href = '#main' }: { href?: string }) {
  return (
    <a className="v3-skip" href={href}>
      Skip to content
    </a>
  );
}
