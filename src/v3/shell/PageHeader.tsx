'use client';

import type { ReactNode } from 'react';
import { PageTitle, RunsheetIcon } from '@/v3/ui';
import { useShell } from './ShellContext';

/**
 * Page header for Home, Roster, Services and the Runsheet tab. Under 900 it is the deep green top
 * bar, edge to edge, with the on-dark logo and the account avatar (revision 5). At 900 and up it
 * sits on the sage ground and the rail carries the logo and account.
 */
export function PageHeader({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  const shell = useShell();
  return (
    <header className="v3-top">
      <div className="v3-top-row">
        <div className="v3-top-l">
          <RunsheetIcon onDark decorative className="v3-top-mark" />
          <PageTitle>{title}</PageTitle>
        </div>
        <div className="v3-top-r">
          {actions}
          {shell ? (
            <button
              type="button"
              className="v3-top-av"
              aria-haspopup="dialog"
              aria-label={`Account: ${shell.user.name}`}
              onClick={shell.openAccount}
            >
              <span aria-hidden="true">{shell.user.initials}</span>
            </button>
          ) : null}
        </div>
      </div>
      {sub ? <p className="v3-top-sub">{sub}</p> : null}
    </header>
  );
}
