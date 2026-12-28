import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { endConnectedAssistant, readConnectedAssistants } from '@/server-actions/v3/shell/connectedAssistants';
import { readLiveNavigation } from '@/server-actions/v3/shell/readLiveNavigation';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { rsvpTeamUrl } from '@/lib/v3/bridge/flag';
import { appMcpOpen, mcpEnabled } from '@/mcp/enabled';
import { ownButtonOpen } from '@/mcp/ownButton';
import { RsvpLinkProvider } from '@/v3/bridge/RsvpLinkContext';
import { OfflineSupport } from '@/v3/offline/OfflineSupport';
import { UpdatePrompt } from '@/v3/recovery/UpdatePrompt';
import { AppShell } from '@/v3/shell/AppShell';
import { RAIL_COOKIE, isRailCollapsed } from '@/v3/shell/railPreference';
import { toShellUser } from '@/v3/shell/shellUser';
import { V3Root } from '@/v3/shell/V3Root';
import { resolveV3Gate } from '@/v3/signin/gate';
import { REQUEST_PATH_HEADER, safeReturnTo, signInHref } from '@/v3/signin/returnTo';
import { SignInScreen } from '@/v3/signin/SignInScreen';

// Session and access are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

/**
 * Every V3 screen (Home, Roster, Services, the service workspace and the Runsheet tab) renders
 * inside this layout. Signed-out visitors go to /signin; signed-in people Rock could not check, or
 * who are on no team, get the matching sign-in state in place. Each page and server action still
 * enforces its own data access: this gate only decides who sees the shell.
 */
export default async function V3Layout({ children }: { children: ReactNode }) {
  const requestPath = safeReturnTo((await headers()).get(REQUEST_PATH_HEADER));
  const gate = await resolveV3Gate();

  if (gate.state === 'signedOut') redirect(signInHref(requestPath));

  if (gate.state !== 'allowed') {
    return (
      <V3Root>
        <SignInScreen state={gate.state} email={gate.email} returnTo={requestPath} />
      </V3Root>
    );
  }

  const collapsed = isRailCollapsed((await cookies()).get(RAIL_COOKIE)?.value);
  const ownButton = await ownButtonOpen();
  const assistants = appMcpOpen() ? { read: readConnectedAssistants, end: endConnectedAssistant } : undefined;
  return (
    <V3Root>
      <AppShell
        user={toShellUser(gate.user)}
        initialCollapsed={collapsed}
        homeCampus={runsheetHomeCampus(gate.user)}
        readLiveNav={readLiveNavigation}
        connectAi={mcpEnabled()}
        ownButton={ownButton}
        assistants={assistants}
        welcome
      >
        {/* A16: the device copy belongs to the signed-in person; the service worker serves the shell offline. */}
        <OfflineSupport personId={gate.user.contact?.id ?? null} />
        <RsvpLinkProvider teamUrl={rsvpTeamUrl()}>{children}</RsvpLinkProvider>
        <UpdatePrompt />
      </AppShell>
    </V3Root>
  );
}
