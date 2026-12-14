import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { cx } from './cx';

/** Decorative spinner. The busy label next to it carries the meaning. */
export function Spinner({ className }: { className?: string }) {
  return <ArrowPathIcon aria-hidden="true" className={cx('v3-ic-s v3-spin', className)} />;
}
