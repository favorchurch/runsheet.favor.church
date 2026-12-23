/* eslint-disable @next/next/no-img-element -- static SVG brand asset */
import { cx } from '@/v3/ui';

const NAME = 'Check in team. Opens RSVP in a new tab';

/** The way into RSVP's team check-in. It opens a new tab, so unsaved runsheet work stays where it is. */
export function RsvpCheckInLink({ href, className }: { href: string; className: string }) {
  return (
    <a className={cx('v3-door', className)} href={href} target="_blank" rel="noopener noreferrer" aria-label={NAME} title={NAME}>
      <img src="/v3/logo/rsvp-icon.svg" alt="" width={20} height={20} />
      <span>Check in team</span>
    </a>
  );
}
