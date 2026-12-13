'use client';

import { ArrowPathIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { Button } from '@/v3/ui';

/** Panel error state with Try again (SPEC section 7). */
export function LoadError({ what, onRetry }: { what: string; onRetry?: () => void }) {
  return (
    <div className="v3-note v3-note-bad" role="alert">
      <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
      <div>
        <b>{what} could not be loaded.</b>
        <p>Rock did not respond. Nothing was changed.</p>
        {onRetry ? (
          <Button className="v3-asg-gap-s" icon={<ArrowPathIcon aria-hidden="true" className="v3-ic" />} onClick={onRetry}>
            Try again
          </Button>
        ) : null}
      </div>
    </div>
  );
}
