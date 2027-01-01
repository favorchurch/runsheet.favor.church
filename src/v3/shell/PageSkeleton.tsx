'use client';

import type { ReactNode } from 'react';
import { PageHeader } from './PageHeader';
import { useShell } from './ShellContext';

const ROWS = 5;

/**
 * Loading state of Home, Roster and Services (SPEC 14.3 C13): the page bar is already there with its
 * title, and the body is placeholder rows in the shape of the list. When the data arrives the
 * placeholders are replaced and the content fades in. Placeholders are plain blocks: nothing in
 * them animates or changes colour (14.20 S2).
 */
export function PageSkeleton({
  title,
  sub,
  campusLine = false,
  pageClassName,
  beforeList,
}: {
  title: ReactNode;
  sub?: ReactNode;
  campusLine?: boolean;
  pageClassName?: string;
  beforeList?: ReactNode;
}) {
  const user = useShell()?.user;
  // While nobody is confirmed the campus is not known: a shape keeps its line.
  const campus = user?.pending ? (
    <span className="v3-ar-bar" aria-hidden="true" style={{ width: 'calc(var(--s6) * 4)' }}>
      &nbsp;
    </span>
  ) : user?.campus ? (
    `${user.campus} campus`
  ) : undefined;
  const second = sub ?? (campusLine ? campus : undefined);
  return (
    <>
      <PageHeader title={title} sub={second} />
      <div className={pageClassName ? `v3-page ${pageClassName}` : 'v3-page'} aria-busy="true">
        <span className="v3-vh" role="status">
          Loading {typeof title === 'string' ? title.toLowerCase() : 'the page'}
        </span>
        {beforeList}
        <ul className="v3-pg-sk" aria-hidden="true">
          {Array.from({ length: ROWS }, (_, index) => (
            <li key={index}>
              <span className="v3-pg-sk-tile" />
              <span className="v3-pg-sk-lines">
                <span className="v3-pg-sk-line" />
                <span className="v3-pg-sk-line v3-pg-sk-short" />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
