'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { Button, Toast } from '@/v3/ui';
import { isAppOutdated, reportActionError, subscribeAppUpdate } from './appUpdate';

export function UpdateToast({ onReload }: { onReload: () => void }) {
  return (
    <div className="v3-update">
      <Toast action={<Button onClick={onReload}>Reload</Button>}>
        Runsheet Studio was updated. Your unsaved changes are kept. Reload.
      </Toast>
    </div>
  );
}

/**
 * Asks for a reload once a server action fails because this tab predates the current deployment.
 * It never reloads by itself: someone may have work on screen that has not been saved.
 */
export function UpdatePrompt() {
  const outdated = useSyncExternalStore(subscribeAppUpdate, isAppOutdated, () => false);

  useEffect(() => {
    const onRejection = (event: PromiseRejectionEvent) => {
      reportActionError(event.reason);
    };
    window.addEventListener('unhandledrejection', onRejection);
    return () => window.removeEventListener('unhandledrejection', onRejection);
  }, []);

  return outdated ? <UpdateToast onReload={() => window.location.reload()} /> : null;
}
