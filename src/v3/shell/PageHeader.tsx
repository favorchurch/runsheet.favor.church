'use client';

import type { ReactNode } from 'react';
import { AvatarPhoto, cx, PageTitle, RunsheetIcon } from '@/v3/ui';
import { useShell } from './ShellContext';
import { SigningIn } from './SigningIn';

/**
 * Page header for Home, Roster, Services and the Runsheet tab. Under 900 it is the deep green top
 * bar, edge to edge, with the on-dark logo and the account avatar (revision 5). At 900 and up it
 * sits on the sage ground and the rail carries the logo and account.
 *
 * `slim`: under 900 the bar is one row with its actions as icons, and leaves out the sub line.
 */
export function PageHeader({ title, sub, actions, slim = false }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; slim?: boolean }) {
  const shell = useShell();
  return (
    <header className={cx('v3-top', slim && 'v3-top-slim')}>
      <div className="v3-top-row">
        <div className="v3-top-l">
          <RunsheetIcon onDark decorative className="v3-top-mark" />
          <PageTitle>{title}</PageTitle>
        </div>
        <div className="v3-top-r">
          {actions}
          {shell?.user.pending ? (
            <SigningIn avatar />
          ) : shell ? (
            <button
              type="button"
              className={cx('v3-top-av', shell.user.photo && 'v3-photo-host')}
              aria-haspopup="dialog"
              aria-label={`Account: ${shell.user.name}`}
              onClick={shell.openAccount}
            >
              <span aria-hidden="true">{shell.user.initials}</span>
              {shell.user.photo ? <AvatarPhoto src={shell.user.photo} /> : null}
            </button>
          ) : null}
        </div>
      </div>
      {sub ? <p className="v3-top-sub">{sub}</p> : null}
    </header>
  );
}
