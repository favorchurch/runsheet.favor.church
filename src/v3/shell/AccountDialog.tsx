'use client';

/* eslint-disable @next/next/no-html-link-for-pages -- /api/auth/logout is an Auth0 route handler, not a page */
import { ArrowRightStartOnRectangleIcon } from '@heroicons/react/24/outline';
import { ConnectAi } from '@/connect-ai/react';
import { Avatar, Dialog } from '@/v3/ui';
import type { ShellUser } from './shellUser';

/** Account sheet: who is signed in, Connect AI under 900 (the rail has it above that), and Sign out. */
export function AccountDialog({ open, onClose, user, connectAi = false }: { open: boolean; onClose: () => void; user: ShellUser; connectAi?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title="Account">
      <div className="v3-acct">
        <Avatar initials={user.initials} name={user.name} photo={user.photo} />
        <div className="v3-acct-who">
          <p className="v3-acct-n">{user.name}</p>
          {user.campus ? <p className="v3-small v3-muted">{user.campus}</p> : null}
          {user.email ? <p className="v3-small v3-muted v3-acct-e">{user.email}</p> : null}
        </div>
      </div>
      {connectAi ? <ConnectAi className="v3-acct-ai" variant="row" surface="sheet" /> : null}
      <a className="v3-btn v3-acct-out" href="/api/auth/logout">
        <ArrowRightStartOnRectangleIcon aria-hidden="true" className="v3-ic" />
        Sign out
      </a>
    </Dialog>
  );
}
