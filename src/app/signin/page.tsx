import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { V3Root } from '@/v3/shell/V3Root';
import { resolveV3Gate } from '@/v3/signin/gate';
import { safeReturnTo } from '@/v3/signin/returnTo';
import { SignInScreen } from '@/v3/signin/SignInScreen';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Sign in' };

interface SignInPageProps {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}

/** Sign-in (SPEC section 5). Someone already let in goes straight to where they were heading. */
export default async function SignInPage({ searchParams }: SignInPageProps) {
  const { returnTo } = await searchParams;
  const target = safeReturnTo(Array.isArray(returnTo) ? returnTo[0] : returnTo);
  const gate = await resolveV3Gate();

  if (gate.state === 'allowed') redirect(target);

  return (
    <V3Root>
      <SignInScreen
        state={gate.state}
        email={gate.state === 'signedOut' ? undefined : gate.email}
        returnTo={target}
      />
    </V3Root>
  );
}
