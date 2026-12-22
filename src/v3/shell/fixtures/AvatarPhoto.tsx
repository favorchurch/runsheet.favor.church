'use client';

import { AppShell } from '../AppShell';
import { PageHeader } from '../PageHeader';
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

function AvatarFixture({ user }: { user: ShellUser }) {
  return (
    <AppShell user={user} current="home">
      <PageHeader title="Home" sub="Sunday 13 December · Manila" />
      <div className="v3-page">
        <p>Fixture body.</p>
      </div>
    </AppShell>
  );
}
