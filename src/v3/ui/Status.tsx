import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
} from '@heroicons/react/24/outline';
import type { ReactNode } from 'react';
import { cx } from './cx';

export type Tone = 'ok' | 'warn' | 'bad' | 'quiet';

const TONE_ICON = {
  ok: CheckCircleIcon,
  warn: ExclamationTriangleIcon,
  bad: ExclamationCircleIcon,
  quiet: InformationCircleIcon,
} as const;

/** Status tag: always an icon plus a word, never colour alone (SPEC section 8). */
export function Tag({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: ReactNode }) {
  const Icon = TONE_ICON[tone];
  return (
    <span className={cx('v3-tag', `v3-tag-${tone}`)}>
      {icon ?? <Icon aria-hidden="true" className="v3-ic-s" />}
      <span>{children}</span>
    </span>
  );
}

/** Orange change dot, or the hollow "saving" dot. Decorative: pair it with text. */
export function Dot({ hollow = false }: { hollow?: boolean }) {
  return <span aria-hidden="true" className={cx('v3-dot', hollow && 'v3-dot-hollow')} />;
}

export function Note({
  tone,
  children,
  icon,
}: {
  tone?: Exclude<Tone, 'quiet'>;
  children: ReactNode;
  icon?: ReactNode;
}) {
  const Icon = tone ? TONE_ICON[tone] : InformationCircleIcon;
  return (
    <div className={cx('v3-note', tone && `v3-note-${tone}`)}>
      {icon ?? <Icon aria-hidden="true" className="v3-ic" />}
      <div>{children}</div>
    </div>
  );
}

/** Polite live region for sync status, toasts and decision counts. */
export function LiveRegion({ children }: { children: ReactNode }) {
  return (
    <div role="status" aria-live="polite" className="v3-vh">
      {children}
    </div>
  );
}

export function Toast({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div role="status" aria-live="polite" className="v3-toast">
      <span>{children}</span>
      {action}
    </div>
  );
}
