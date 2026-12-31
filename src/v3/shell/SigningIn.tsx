import { Spinner } from '@/v3/ui';

/**
 * "Signing in" at the right of a page header under 900, where the account avatar goes. From 900 the rail
 * says it instead (AppShell), and this one is not displayed.
 */
export function SigningIn({ avatar = false }: { avatar?: boolean }) {
  return (
    <span className="v3-top-pend" role="status">
      <Spinner />
      Signing in
      {avatar ? <span className="v3-top-av v3-av-pend" aria-hidden="true" /> : null}
    </span>
  );
}
