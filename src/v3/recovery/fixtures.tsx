'use client';

import { AppShell } from '@/v3/shell/AppShell';
import { PageHeader } from '@/v3/shell/PageHeader';
import '@/v3/shell/shell.css';
import '@/v3/signin/signin.css';
import { AppErrorScreen, PageErrorView } from './ErrorScreens';
import { NotFoundScreen } from './StatusScreen';
import { UpdateToast } from './UpdatePrompt';
import './recovery.css';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const DIGEST = '2847193056';
const noop = () => undefined;

/** A page failed inside the app shell. */
export function RecoveryPageError() {
  return (
    <AppShell user={MARA} current="services">
      <PageErrorView digest={DIGEST} onRetry={noop} />
    </AppShell>
  );
}

/** The app itself failed, above the shell. */
export function RecoveryAppError() {
  return <AppErrorScreen digest={DIGEST} onReload={noop} />;
}

/** Unknown address. */
export function RecoveryNotFound() {
  return <NotFoundScreen />;
}

/** An open tab after a deploy. */
export function RecoveryUpdatePrompt({ kept = true }: { kept?: boolean }) {
  return (
    <AppShell user={MARA} current="services">
      <PageHeader title="Services" sub="Manila" />
      <div className="v3-page">
        <p className="v3-muted">Fixture page body. The reload prompt is the subject of this render.</p>
      </div>
      <UpdateToast onReload={noop} kept={kept} />
    </AppShell>
  );
}

/** The same where the draft is not on the device (runsheet 542). */
export function RecoveryUpdatePromptUnkept() {
  return <RecoveryUpdatePrompt kept={false} />;
}
