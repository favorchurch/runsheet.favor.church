import Image from 'next/image';
import type { ReactNode } from 'react';
import { PageTitle, RunsheetIcon, RunsheetLockup } from '@/v3/ui';

/**
 * A full page with one message and its actions, for when the app shell cannot be shown: an unknown
 * address, or a failure above the shell. Same card as the sign-in screen (signin.css).
 */
export function StatusScreen({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <div className="v3-signin">
      <main id="main" tabIndex={-1} className="v3-signin-main">
        <div className="v3-signin-card">
          <div className="v3-signin-brand">
            <RunsheetLockup className="v3-signin-lockup" />
            <RunsheetIcon decorative className="v3-signin-mark" />
          </div>
          <PageTitle>{title}</PageTitle>
          <p className="v3-signin-lead">{lead}</p>
          <div className="v3-signin-actions">{children}</div>
        </div>
      </main>
      <footer className="v3-signin-foot">
        <Image src="/img/favorlogo-black-on-transparent.png" alt="" width={20} height={20} />
        <span>Favor Church</span>
      </footer>
    </div>
  );
}

/** Unknown addresses, and old links that are not a runsheet number. */
export function NotFoundScreen() {
  return (
    <StatusScreen title="Page not found" lead="This link does not match any page in Runsheet Studio.">
      {/* A full load, not a client navigation: this page renders outside the V3 layout. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a className="v3-btn v3-btn-primary v3-btn-wide" href="/">
        Go to Home
      </a>
    </StatusScreen>
  );
}
