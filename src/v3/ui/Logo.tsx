/* eslint-disable @next/next/no-img-element -- static SVG brand assets; next/image adds nothing for SVG */
import { cx } from './cx';

/** Runsheet Studio's sage diamond with an orange right side and a white three-line page. */
export const LOGO = {
  icon: '/v3/logo/runsheet-icon.svg',
  iconOnDark: '/v3/logo/runsheet-icon-on-dark.svg',
  lockup: '/v3/logo/runsheet-lockup.svg',
} as const;

/** Use the square-free mark in the green rail and dark top bar so the diamond stays visible. */
export function RunsheetIcon({
  onDark = false,
  className,
  decorative = false,
}: {
  onDark?: boolean;
  className?: string;
  decorative?: boolean;
}) {
  return (
    <img
      src={onDark ? LOGO.iconOnDark : LOGO.icon}
      alt={decorative ? '' : 'Runsheet'}
      className={cx('v3-brand-mark', className)}
      width={40}
      height={40}
    />
  );
}

/** Full lockup (icon over the "Runsheet Studio" wordmark), used on sign-in. */
export function RunsheetLockup({ className }: { className?: string }) {
  return <img src={LOGO.lockup} alt="Runsheet Studio" className={className} width={340} height={213} />;
}
