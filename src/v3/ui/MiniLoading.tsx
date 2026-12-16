import type { CSSProperties } from 'react';
import { cx } from './cx';
import { Spinner } from './Spinner';

/**
 * The inline loading state of one section that is still being read: a spinner and a short label,
 * as tall as the section it stands in for (`rows` is about how many list rows it will hold). The
 * page header and every other section stay on screen around it, so a tab switch never waits on
 * the slowest read. It is a status region with an accessible label; the spinner stops under
 * prefers-reduced-motion and the account's reduced-motion preference (mini-loading.css).
 */
export function MiniLoading({ label, rows = 2, className }: { label: string; rows?: number; className?: string }) {
  return (
    <div role="status" aria-label={label} className={cx('v3-mini', className)} style={{ '--mini-rows': rows } as CSSProperties}>
      <Spinner />
      <span className="v3-mini-t" aria-hidden="true">
        {label}
      </span>
    </div>
  );
}
