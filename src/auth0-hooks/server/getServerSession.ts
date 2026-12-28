import 'server-only';

import { getSession, type Session } from '@auth0/nextjs-auth0';
import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextRequest, NextResponse } from 'next/server';
import { REQUEST_PATH_HEADER, signInHref } from '@/v3/signin/returnTo';
import { callerSession, type CallerSession } from './callerSession';
import { ROCK_PERSON_FOUND_CLAIM, ROCK_PERSON_IDS_CLAIM, ROCK_PERSON_ID_CLAIM } from './claims';

function getRequestPath(requestHeaders: Headers): string {
  const pathname = requestHeaders.get('x-invoke-path') || '/';
  const query = requestHeaders.get('x-invoke-query');

  return `${pathname}${query ? `?${query}` : ''}`;
}

function getRequestUrl(requestHeaders: Headers): string {
  const configuredBaseUrl =
    process.env.AUTH0_BASE_URL || process.env.NEXT_PUBLIC_AUTH0_BASE_URL || 'http://localhost';
  const baseUrl = new URL(
    configuredBaseUrl.startsWith('http') ? configuredBaseUrl : `https://${configuredBaseUrl}`
  );

  const protocol = requestHeaders.get('x-forwarded-proto') || baseUrl.protocol.replace(/:$/, '');
  const host = requestHeaders.get('x-forwarded-host') || requestHeaders.get('host') || baseUrl.host;

  return `${protocol}://${host}${getRequestPath(requestHeaders)}`;
}

async function readServerSession(): Promise<Session | null | undefined> {
  const headerStore = await headers();
  const requestHeaders = new Headers(headerStore);
  const request = new NextRequest(getRequestUrl(requestHeaders), {
    headers: requestHeaders,
  });

  return getSession(request, new NextResponse());
}

/** The session of a person who arrived with their own token, in the shape a signed-in browser has. */
function sessionOfCaller({ contact, sub, personId, personIds }: CallerSession): Session {
  const nameParts = [contact.nickName || contact.firstName, contact.lastName].filter(Boolean).join(' ');
  return {
    user: {
      name: contact.fullName || nameParts,
      email: contact.email,
      ...(sub ? { sub } : {}),
      [ROCK_PERSON_ID_CLAIM]: personId,
      [ROCK_PERSON_FOUND_CLAIM]: true,
      [ROCK_PERSON_IDS_CLAIM]: personIds,
    },
  };
}

const readServerSessionOncePerRequest = cache(readServerSession);

/**
 * A caller (runAsCaller) is answered as themselves, ahead of the memo, and no cookie is read. Otherwise memoized per
 * request (React `cache()`): the gate, the page and `getRockSession` share one Auth0 read.
 */
export function getServerSession(): Promise<Session | null | undefined> {
  const caller = callerSession();
  return caller ? Promise.resolve(sessionOfCaller(caller)) : readServerSessionOncePerRequest();
}

export async function requireServerSession(): Promise<Session> {
  const session = await getServerSession();
  if (session?.user) {
    return session;
  }

  // /signin, not the login route: the same rules then apply to an old link after Sign out.
  redirect(signInHref((await headers()).get(REQUEST_PATH_HEADER) ?? '/'));
}
