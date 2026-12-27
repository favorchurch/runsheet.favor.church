'use client';

import { SignalSlashIcon } from '@heroicons/react/24/outline';
import { formatConfirmed } from './time';

/**
 * The dark offline strip (M10, M24): what is shown is the last confirmed copy, and when it was
 * confirmed. `extra` adds what still works, e.g. "Team views still work."
 */
export function OfflineStrip({ confirmedAt, extra, now }: { confirmedAt?: string; extra?: string; now?: Date }) {
  const time = confirmedAt ? formatConfirmed(confirmedAt, now) : '';
  return (
    <div className="v3-off-strip" role="status">
      <SignalSlashIcon aria-hidden="true" className="v3-ic-s" />
      <span>
        {time ? `Offline. Showing what was last confirmed at ${time}.` : 'Offline. Showing what was last confirmed on this device.'}
        {extra ? ` ${extra}` : ''}
      </span>
    </div>
  );
}
