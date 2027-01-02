'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getDraftDevice, type DraftDevice } from '@/v3/draft/device/store';
import { Button, Toast } from '@/v3/ui';
import { isAppOutdated, reportActionError, subscribeAppUpdate } from './appUpdate';

/** `kept`: the draft is on the device. Null while that is not known, and then nothing is said of the changes. */
export function UpdateToast({ onReload, kept = true }: { onReload: () => void; kept?: boolean | null }) {
  const changes = kept ? 'Your unsaved changes are kept. Reload.' : 'Copy your unsaved changes before you reload.';
  const ref = useRef<HTMLDivElement>(null);

  // Any other message keeps above this one, which stays until the reload (recovery.css).
  useLayoutEffect(() => {
    const toast = ref.current?.querySelector<HTMLElement>('.v3-toast');
    if (!toast || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty('--v3-update-h', `${toast.offsetHeight}px`));
    observer.observe(toast);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--v3-update-h');
    };
  }, []);

  return (
    <div ref={ref} className="v3-update">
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
  const [device, setDevice] = useState<DraftDevice | null>(null);
  // Followed while the prompt shows: a write that stops working, or works again, changes what it says.
  const watch = useCallback((told: () => void) => device?.watch(told) ?? (() => undefined), [device]);
  const kept = useSyncExternalStore(watch, () => device?.keeps ?? null, () => null);

  // Asked only once the prompt shows, so a page without it opens no storage. Imported with the page: this tab is
  // older than the deployment, so a chunk loaded now may be gone.
  useEffect(() => {
    if (outdated) void getDraftDevice().then(setDevice);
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
