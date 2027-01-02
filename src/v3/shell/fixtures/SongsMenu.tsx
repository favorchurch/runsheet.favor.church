'use client';

import { useEffect } from 'react';
import { AppShell } from '../AppShell';
import { PageHeader } from '../PageHeader';
import { useShell } from '../ShellContext';
import type { ShellUser } from '../shellUser';
import '../shell.css';

/**
 * The Account window over Home (issue 766): with no Connect AI, with the earlier one, and with the app's own button.
 * Made-up person; nothing here reads Rock.
 */
const USER: ShellUser = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };

/** Opens the Account window through the shell's own control, once the shell has mounted. */
function OpenAccountOnLoad() {
  const openAccount = useShell()?.openAccount;
  useEffect(() => {
    openAccount?.();
  }, [openAccount]);
  return null;
}

function AccountOverHome({ connectAi = false, ownButton = false }: { connectAi?: boolean; ownButton?: boolean }) {
  return (
    <AppShell user={USER} rosterCount={2} current="home" connectAi={connectAi} ownButton={ownButton}>
      <OpenAccountOnLoad />
      <PageHeader title="Home" sub="Sunday 13 December · Manila" />
      <div className="v3-page">
        <p className="v3-muted">Fixture SM766. The Account window is open over Home.</p>
      </div>
    </AppShell>
  );
}

/** No Connect AI: the Account window has Songs, then Sign out. */
export function SM766AccountNone() {
  return <AccountOverHome />;
}

/** The earlier Connect AI row under Songs. */
export function SM766AccountLegacy() {
  return <AccountOverHome connectAi />;
}

/** The app's own Connect AI button under Songs. */
export function SM766AccountOwn() {
  return <AccountOverHome ownButton />;
}
