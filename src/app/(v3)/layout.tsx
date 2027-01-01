import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { endConnectedAssistant, readConnectedAssistants } from '@/server-actions/v3/shell/connectedAssistants';
import { readLiveNavigation } from '@/server-actions/v3/shell/readLiveNavigation';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { rsvpTeamUrl } from '@/lib/v3/bridge/flag';
import { appMcpOpen, mcpEnabled } from '@/mcp/enabled';
import { ownButtonOpen } from '@/mcp/ownButton';
import { HomeStage } from '@/v3/arrival/home/HomeStage';
import { ArrivalShell } from '@/v3/arrival/skeleton/ArrivalShell';
import { arrivalPage } from '@/v3/arrival/skeleton/page';
import { RsvpLinkProvider } from '@/v3/bridge/RsvpLinkContext';
import { OfflineSupport } from '@/v3/offline/OfflineSupport';
import { UpdatePrompt } from '@/v3/recovery/UpdatePrompt';
import { AppShell } from '@/v3/shell/AppShell';
import { toConfirmedPerson } from '@/v3/shell/confirmedPerson';
import { RAIL_COOKIE, isRailCollapsed } from '@/v3/shell/railPreference';
import { toShellUser } from '@/v3/shell/shellUser';
import { V3Root } from '@/v3/shell/V3Root';
import { resolveV3Gate, type V3Gate } from '@/v3/signin/gate';
import { REQUEST_PATH_HEADER, safeReturnTo, signInHref } from '@/v3/signin/returnTo';
import { SignInScreen } from '@/v3/signin/SignInScreen';

// Session and access are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

interface AdmittedProps {
  /** Before the session was read: a read that starts later has a later time, however long each takes. */
  readAt: string;
  gate: V3Gate | Promise<V3Gate>;
  requestPath: string;
  collapsed: boolean;
  children: ReactNode;
}

/** What the gate's answer gives: the shell with the page in it, or the sign-in state in place of both. */
async function Admitted({ readAt, gate: answer, requestPath, collapsed, children }: AdmittedProps) {
  const gate = await answer;
  if (gate.state === 'signedOut') redirect(signInHref(requestPath));
  if (gate.state !== 'allowed') return <SignInScreen state={gate.state} email={gate.email} returnTo={requestPath} />;

  const ownButton = await ownButtonOpen();
  const assistants = appMcpOpen() ? { read: readConnectedAssistants, end: endConnectedAssistant } : undefined;
  // The service worker keeps /offline and shows it later for any address, "/" too: that HTML confirms nobody,
  // so nothing saved on the device is shown or deleted on the strength of it.
  const person = arrivalPage(requestPath) === '/offline' ? null : toConfirmedPerson(gate.user);
  return (
    <AppShell
      user={toShellUser(gate.user)}
      confirmed={person && { ...person, accessStamp: viewerStamp(gate.user) }}
      readAt={readAt}
      initialCollapsed={collapsed}
      homeCampus={runsheetHomeCampus(gate.user)}
      readLiveNav={readLiveNavigation}
      connectAi={mcpEnabled()}
      ownButton={ownButton}
      assistants={assistants}
      liveRosterCount
      welcome
    >
      {/* A16: the device copy belongs to the signed-in person; the service worker serves the shell offline. */}
      <OfflineSupport personId={gate.user.contact?.id ?? null} />
      <HomeStage>
        <RsvpLinkProvider teamUrl={rsvpTeamUrl()}>{children}</RsvpLinkProvider>
      </HomeStage>
      <UpdatePrompt />
    </AppShell>
  );
}

/**
 * Every V3 screen (Home, Roster, Services, the service workspace and the Runsheet tab) renders
 * inside this layout. Signed-out visitors go to /signin; signed-in people Rock could not check, or
 * who are on no team, get the matching sign-in state in place. Each page and server action still
 * enforces its own data access: this gate only decides who sees the shell.
 *
 * Issue 624: the session cookie is read before anything is sent, so signed out is still an HTTP redirect.
 * The Rock access lookup takes longer: meanwhile the shell shows with no person in it, and the page is put
 * in only once the gate let the person in.
 */
export default async function V3Layout({ children }: { children: ReactNode }) {
  const readAt = new Date().toISOString();
  const requestPath = safeReturnTo((await headers()).get(REQUEST_PATH_HEADER));
  let onSignedIn = () => {};
  const signedIn = new Promise<null>((resolve) => {
    onSignedIn = () => resolve(null);
  });
  const gate = resolveV3Gate({ onSignedIn });
  // The whole answer when there is no session (or no wait), null when Rock is still being asked.
  const answer = await Promise.race([gate, signedIn]);
  if (answer?.state === 'signedOut') redirect(signInHref(requestPath));

  const collapsed = isRailCollapsed((await cookies()).get(RAIL_COOKIE)?.value);
  if (answer) return <V3Root>{await Admitted({ readAt, gate: answer, requestPath, collapsed, children })}</V3Root>;
  return (
    <V3Root>
      <Suspense fallback={<ArrivalShell initialCollapsed={collapsed} asked={requestPath} />}>
        <Admitted readAt={readAt} gate={gate} requestPath={requestPath} collapsed={collapsed}>
          {children}
        </Admitted>
      </Suspense>
    </V3Root>
  );
}
