'use client';

import { useEffect } from 'react';
import { getOfflineStore } from './store';

export const SERVICE_WORKER_URL = '/v3-sw.js';

/** Registers the service worker (production builds only: it would serve stale dev chunks). */
export async function registerServiceWorker(options: { refreshShell: boolean }): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return null;
  try {
    const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope: '/' });
    const worker = registration.active ?? registration.waiting ?? registration.installing;
    worker?.postMessage({ type: 'cache-shell', force: options.refreshShell });
    return registration;
  } catch {
    return null;
  }
}

/** Deletes every runsheet kept on this device and the cached shell (sign-out, or nobody signed in). */
export async function clearOfflineData(): Promise<void> {
  await getOfflineStore()
    .then((store) => store.clear())
    .catch(() => undefined);
  navigator.serviceWorker?.controller?.postMessage({ type: 'clear' });
}

const claims = new Map<number, { done: Promise<void>; settle: () => void }>();

function claimOf(personId: number) {
  let claim = claims.get(personId);
  if (!claim) {
    let settle = () => {};
    const done = new Promise<void>((resolve) => {
      settle = () => resolve();
    });
    claims.set(personId, (claim = { done, settle }));
  }
  return claim;
}

/**
 * Resolves once OfflineSupport has made the device copy this person's in this tab. A save made
 * before that is refused by the store, so a first Home after a sign-in waits for it.
 */
export function whenDeviceClaimed(personId: number): Promise<void> {
  return claimOf(personId).done;
}

/**
 * Mount once inside the signed-in shell. Makes the device copy belong to this person (a different
 * person's cached plans and offline changes are deleted first) and registers the service worker,
 * refreshing the cached shell when the person changed. `personId` null means nobody is signed in.
 */
export function OfflineSupport({ personId }: { personId: number | null }) {
  useEffect(() => {
    if (personId === null) {
      void clearOfflineData();
      return;
    }
    void getOfflineStore()
      .then((store) => store.ensureIdentity(personId))
      .catch(() => false)
      .then((changed) => {
        claimOf(personId).settle();
        return registerServiceWorker({ refreshShell: changed });
      });
  }, [personId]);
  return null;
}
