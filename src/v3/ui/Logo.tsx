/* eslint-disable @next/next/no-img-element -- static SVG brand assets; next/image adds nothing for SVG */
import { cx } from './cx';

/** Logo files live in public/v3/logo, copied unchanged from the stamped prototype (option K). */
export const LOGO = {
  icon: '/v3/logo/runsheet-icon.svg',
  iconOnDark: '/v3/logo/runsheet-icon-on-dark.svg',
  lockup: '/v3/logo/runsheet-lockup.svg',
} as const;

/** The icon. Use onDark in the green rail and on the dark top bar; the original colours only on light grounds. */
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
