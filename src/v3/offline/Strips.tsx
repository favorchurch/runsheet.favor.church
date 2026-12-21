'use client';

import { ExclamationTriangleIcon, LockClosedIcon, SignalSlashIcon } from '@heroicons/react/24/outline';
import type { ReactNode } from 'react';
import { formatConfirmed } from './time';

/**
 * The dark offline strip (M10, M24): what is shown is the last confirmed copy, and when it was
 * confirmed. `extra` adds what still works, e.g. "Edits stay on this device until you reconnect."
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

/** The light red strip under the service header after reconnecting (M25, M28), with one action. */
export function AlertStrip({
  icon = 'warn',
  children,
  action,
  onAction,
  secondaryAction,
  onSecondaryAction,
}: {
  icon?: 'warn' | 'lock';
  children: ReactNode;
  action?: string;
  onAction?: () => void;
  secondaryAction?: string;
  onSecondaryAction?: () => void;
}) {
  const Icon = icon === 'lock' ? LockClosedIcon : ExclamationTriangleIcon;
  return (
    <div className="v3-off-strip v3-off-strip-alert" role={icon === 'lock' ? 'alert' : 'status'}>
      <Icon aria-hidden="true" className="v3-ic-s" />
      <span className="v3-off-strip-t">{children}</span>
      {action && onAction ? (
        <button type="button" className="v3-off-strip-act" onClick={onAction}>
          {action}
        </button>
      ) : null}
      {secondaryAction && onSecondaryAction ? (
        <button type="button" className="v3-off-strip-act" onClick={onSecondaryAction}>
          {secondaryAction}
        </button>
      ) : null}
    </div>
  );
}
