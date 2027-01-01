'use client';

/* eslint-disable @next/next/no-html-link-for-pages -- /api/auth/logout is an Auth0 route handler, not a page */
import { useContext } from 'react';
import { ArrowRightStartOnRectangleIcon } from '@heroicons/react/24/outline';
import { ConnectAi as OwnConnectAi } from '@/connect-ai/own/react';
import { ConnectAi } from '@/connect-ai/react';
import { clearThenSignOut } from '@/v3/offline/OfflineSupport';
import { Avatar, cx, Dialog } from '@/v3/ui';
import { AssistantDotContext, ConnectedAssistantsSection } from './ConnectedAssistantsSection';
import type { ConnectedAssistants } from './connectedAssistants';
import type { ShellUser } from './shellUser';

export interface AccountDialogProps {
  open: boolean;
  onClose: () => void;
  user: ShellUser;
  connectAi?: boolean;
  /** Shows the app's own sign-in button (1.3.0) instead of 1.1.0. */
  ownButton?: boolean;
  /** Server actions for listing and ending connected assistants. */
  assistants?: ConnectedAssistants;
}

/** Account sheet: who is signed in, Connect AI under 900 (the rail has it above that), connected assistants when supplied, and Sign out. */
export function AccountDialog({ open, onClose, user, connectAi = false, ownButton = false, assistants }: AccountDialogProps) {
  const dot = useContext(AssistantDotContext);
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
      {ownButton ? (
        <OwnConnectAi className="v3-acct-ai" variant="row" surface="sheet" config={dot?.config} />
      ) : connectAi ? (
        <ConnectAi className="v3-acct-ai" variant="row" surface="sheet" />
      ) : null}
      {assistants ? (
        <ConnectedAssistantsSection open={open} assistants={assistants} onChanged={dot?.refresh} />
      ) : null}
      <a className={cx('v3-btn v3-acct-out', assistants && 'v3-acct-out-wide')} href="/api/auth/logout" onClick={clearThenSignOut}>
        <ArrowRightStartOnRectangleIcon aria-hidden="true" className="v3-ic" />
        Sign out
      </a>
    </Dialog>
  );
}
