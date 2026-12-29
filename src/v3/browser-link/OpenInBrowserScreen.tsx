import Image from 'next/image';
import { PageTitle, RunsheetIcon, RunsheetLockup, SkipLink } from '@/v3/ui';

/**
 * Shown to Facebook's in-app browser instead of the page asked for (issue 581): how to open it in the
 * phone's own browser. It names nothing about the page. A plain link, so nothing is loaded ahead of a tap.
 */
export function OpenInBrowserScreen({ path }: { path: string }) {
  return (
    <>
      <SkipLink />
      <div className="v3-signin">
        <main id="main" tabIndex={-1} className="v3-signin-main">
          <div className="v3-signin-card">
            <div className="v3-signin-brand">
              <RunsheetLockup className="v3-signin-lockup" />
              <RunsheetIcon decorative className="v3-signin-mark" />
            </div>
            <PageTitle tabIndex={-1}>Open this in your browser</PageTitle>
            <p className="v3-signin-lead">Runsheet Studio does not open inside Facebook or Messenger. Use Safari or Chrome.</p>
            <ol className="v3-signin-steps">
              <li>Tap the menu (three dots) at the edge of this screen.</li>
              <li>Choose the option to open in your browser.</li>
              <li>In Safari or Chrome, tap Continue.</li>
            </ol>
            <div className="v3-signin-actions">
              <a className="v3-btn v3-btn-primary v3-btn-wide" href={path}>
                Continue
              </a>
            </div>
          </div>
        </main>
        <footer className="v3-signin-foot">
          <Image src="/img/favorlogo-black-on-transparent.png" alt="" width={20} height={20} />
          <span>Favor Church</span>
        </footer>
      </div>
    </>
  );
}
