'use client';

import { useEffect } from 'react';
import { AppShell } from '../AppShell';
import { PageHeader } from '../PageHeader';
import { useShell } from '../ShellContext';
import type { ShellUser } from '../shellUser';
import '../shell.css';

const USER: ShellUser = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };

// An 8 by 8 picture, stored as a PNG so the fixture draws no colours of its own. It loads like a Rock photo does.
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAMAAADz0U65AAAABlBMVEVef2Pz7+QI8ftwAAAAU0lEQVR4AQFIALf/AAAAAAAAAAAAAAAAAQEBAQAAAAABAQEBAQEAAAABAQEBAQEAAAAAAQEBAQAAAAABAQEBAQEAAAEBAQEBAQEBAAEBAQEBAQEBBOMAK9E5ka0AAAAASUVORK5CYII=';

// Not an image, so it fails to decode. The shell must show the initials and no broken picture.
const BROKEN = 'data:image/png;base64,bm90IGEgcG5n';

/** The person's photo drawn over the initials in the rail, top bar and Account sheet (a data: image). */
export function ShellAvatarPhoto() {
  return <AvatarFixture user={{ ...USER, photo: PHOTO }} />;
}

/** The same shell, with an address that fails: the initials stay and no broken picture shows. */
export function ShellAvatarBroken() {
  return <AvatarFixture user={{ ...USER, photo: BROKEN }} />;
}

/** The photo with the rail collapsed to 72: the icon-only account button shows the picture. */
export function ShellAvatarPhotoCollapsed() {
  return <AvatarFixture user={{ ...USER, photo: PHOTO }} collapsed />;
}

/** The collapsed rail with an address that fails: the icon-only account button keeps the initials. */
export function ShellAvatarBrokenCollapsed() {
  return <AvatarFixture user={{ ...USER, photo: BROKEN }} collapsed />;
}

/** The Account sheet already open on load, with the picture in it. */
export function ShellAvatarPhotoAccount() {
  return <AvatarFixture user={{ ...USER, photo: PHOTO }} account />;
}

/** The Account sheet already open on load, with an address that fails: the sheet keeps the initials. */
export function ShellAvatarBrokenAccount() {
  return <AvatarFixture user={{ ...USER, photo: BROKEN }} account />;
}

// The Next.js development badge sits over the rail's account button and hid the initials in the review captures. Fixtures only.
const HIDE_DEV_BADGE = 'nextjs-portal { display: none !important; }';

function AvatarFixture({ user, collapsed = false, account = false }: { user: ShellUser; collapsed?: boolean; account?: boolean }) {
  return (
    <>
      <style>{HIDE_DEV_BADGE}</style>
      <AppShell user={user} current="home" initialCollapsed={collapsed}>
        {account ? <OpenAccountOnLoad /> : null}
        <PageHeader title="Home" sub="Sunday 13 December · Manila" />
        <div className="v3-page">
          <p>Fixture body.</p>
        </div>
      </AppShell>
    </>
  );
}

/** Opens the Account sheet through the shell's own control, once the shell has mounted. */
function OpenAccountOnLoad() {
  const openAccount = useShell()?.openAccount;
  useEffect(() => {
    openAccount?.();
  }, [openAccount]);
  return null;
}
