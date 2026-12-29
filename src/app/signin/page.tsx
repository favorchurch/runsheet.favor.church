import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { RAIL_COOKIE, isRailCollapsed } from '@/v3/shell/railPreference';
import { V3Root } from '@/v3/shell/V3Root';
import { resolveV3Gate } from '@/v3/signin/gate';
import { safeReturnTo } from '@/v3/signin/returnTo';
import { ATTEMPT_COOKIE, SIGNED_OUT_COOKIE, VERSION_RETURN_COOKIE, shouldAutoStart, signInProblem } from '@/v3/signin/signInFlow';
import { SignInScreen } from '@/v3/signin/SignInScreen';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Sign in' };

interface SignInPageProps {
  searchParams: Promise<{ returnTo?: string | string[]; problem?: string | string[] }>;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Sign-in (SPEC section 5). Someone already let in goes straight to where they were heading. */
export default async function SignInPage({ searchParams }: SignInPageProps) {
  const query = await searchParams;
  const asked = safeReturnTo(first(query.returnTo));
  const gate = await resolveV3Gate();

  if (gate.state === 'allowed') redirect(asked);

  const jar = await cookies();
  // After the version sign-out everyone arrives by way of Home: go back to the page that was open.
  const target = asked === '/' && gate.state === 'signedOut' ? safeReturnTo(jar.get(VERSION_RETURN_COOKIE)?.value) : asked;
  const arrival = {
    state: gate.state,
    problem: first(query.problem),
    signedOut: jar.has(SIGNED_OUT_COOKIE),
    attempted: jar.has(ATTEMPT_COOKIE),
  };

  const autoStart = shouldAutoStart(arrival);

  return (
    <V3Root>
      <SignInScreen
        state={gate.state}
        email={gate.state === 'signedOut' ? undefined : gate.email}
        returnTo={target}
        autoStart={autoStart}
        problem={signInProblem(arrival)}
        signedOut={gate.state === 'signedOut' && arrival.signedOut}
        railCollapsed={autoStart && isRailCollapsed(jar.get(RAIL_COOKIE)?.value)}
      />
    </V3Root>
  );
}
