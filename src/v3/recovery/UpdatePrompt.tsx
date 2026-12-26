'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { getDraftDevice } from '@/v3/draft/device/store';
import { Button, Toast } from '@/v3/ui';
import { isAppOutdated, reportActionError, subscribeAppUpdate } from './appUpdate';

/** `kept`: the draft is on the device. Null while that is not known, and then nothing is said of the changes. */
export function UpdateToast({ onReload, kept = true }: { onReload: () => void; kept?: boolean | null }) {
  const changes = kept ? 'Your unsaved changes are kept. Reload.' : 'Save your changes before you reload.';
  return (
    <div className="v3-update">
      <Toast action={<Button onClick={onReload}>Reload</Button>}>
        Runsheet Studio was updated.{kept === null ? null : ` ${changes}`}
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
  const [kept, setKept] = useState<boolean | null>(null);

  // Asked only once the prompt shows, so a page without it opens no storage. Imported with the page: this tab is
  // older than the deployment, so a chunk loaded now may be gone.
  useEffect(() => {
    if (outdated) void getDraftDevice().then((device) => setKept(!device.blocked));
  }, [outdated]);

  useEffect(() => {
    const onRejection = (event: PromiseRejectionEvent) => {
      reportActionError(event.reason);
    };
    window.addEventListener('unhandledrejection', onRejection);
    return () => window.removeEventListener('unhandledrejection', onRejection);
  }, []);

  return outdated ? <UpdateToast kept={kept} onReload={() => window.location.reload()} /> : null;
}
