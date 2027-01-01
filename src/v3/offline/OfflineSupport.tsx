'use client';

import { useEffect, type MouseEvent } from 'react';
import { setAppIconCount } from '@/v3/shell/countIcons';
import { useShell } from '@/v3/shell/ShellContext';
import { clearCompareReturns } from '@/v3/workspace/compareReturn';
import { leaveDevice, mayUseDevice, passDevice } from './deviceTurn';
import { dropOtherAccess } from './savedCopies';
import { clearIsOwed, getOfflineStore, oweClear } from './store';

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

/**
 * Deletes every runsheet kept on this device, the cached shell and this tab's remembered compares (sign-out, or
 * nobody signed in). The clear is first marked as owed, so that a device store that never answers leaves nothing
 * readable and is emptied by a later load. The service worker is asked too, without waiting for the store. Resolves
 * true only when the device's own store was emptied. `signedOut` false leaves the device's turn as it is.
 */
export async function clearOfflineData({ signedOut = true } = {}): Promise<boolean> {
  setAppIconCount(0);
  clearCompareReturns();
  const owed = oweClear();
  // At once, so that this person's other tabs do not wait for the store.
  if (signedOut) passDevice();
  navigator.serviceWorker?.controller?.postMessage({ type: 'clear' });
  return getOfflineStore()
    .then(async (store) => {
      await store.clear(owed);
      // The memory fallback has removed nothing that is on the device.
      return store.onDevice;
    })
    .catch(() => false);
}

/** Finishes the clear a sign-out still owes, if any. A claim of the device does the same first. */
export async function finishOwedClear(): Promise<void> {
  if (!clearIsOwed()) return;
  await getOfflineStore()
    .then((store) => store.clear(true))
    .catch(() => undefined);
}

/** A stuck device store must never stop anyone signing out: all of a sign-out's clearing gets this long. */
const SIGN_OUT_WAIT_MS = 1_500;
/**
 * The page's own clear gets most of it, so that a slow device can still finish. The browser request, which must
 * cross the network, keeps the last 500 ms, or more when the clear fails sooner.
 */
const OWN_CLEAR_WAIT_MS = 1_000;

/** What `work` resolves, or false once it has failed or had its time. */
function inTime(work: Promise<boolean>, ms: number): Promise<boolean> {
  const late = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms));
  return Promise.race([work.catch(() => false), late]);
}

/**
 * Asks src/app/api/device-clear to have the browser delete what the page could not. That also deletes the
 * unsaved drafts, unsaved edits and view preferences here, so only a pressed Sign out does it.
 */
async function askBrowserToClear(): Promise<boolean> {
  await fetch('/api/device-clear', { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
  return true;
}

/**
 * For a Sign out link: empties the device, then leaves. When the page's own clear did not finish or failed, the
 * browser is asked to do it first, and the page leaves whatever it answers. A browser that ignores the answer
 * still owes the clear. The link stays a link, so it signs out without JavaScript and in a new tab.
 */
export function clearThenSignOut(event: MouseEvent<HTMLAnchorElement>): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const href = event.currentTarget.getAttribute('href')!;
  leaveDevice(href);
  const cleared = inTime(clearOfflineData(), OWN_CLEAR_WAIT_MS).then((emptied) => emptied || askBrowserToClear());
  void inTime(cleared, SIGN_OUT_WAIT_MS).then(() => window.location.assign(href));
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
 * Once the device is theirs, copies saved under other access than this load's are deleted, so that the
 * offline page cannot list them either.
 */
export function OfflineSupport({ personId }: { personId: number | null }) {
  const shell = useShell();
  const confirmed = shell?.confirmed;
  // A later read made with other access knows better than the load's answer.
  const access = confirmed && confirmed.personId === personId ? (shell.revokedBy ?? confirmed.accessStamp) : null;
  // The layout is not of the newest read: the device is not claimed for whom it names.
  const passed = shell?.revokedBy !== undefined && shell.revokedBy !== confirmed?.accessStamp;
  useEffect(() => {
    if (personId === null || access === null || access === undefined) return;
    void whenDeviceClaimed(personId).then(() => dropOtherAccess({ personId, accessStamp: access }));
  }, [personId, access]);

  useEffect(() => {
    if (passed) return;
    if (personId === null) {
      // No new turn: nobody took the device over.
      void clearOfflineData({ signedOut: false });
      return;
    }
    void getOfflineStore()
      .then((store) => store.ensureIdentity(personId))
      .catch(() => false)
      .then((changed) => {
        claimOf(personId).settle();
        // The cached shell is a copy on the device too.
        if (!mayUseDevice()) return null;
        return registerServiceWorker({ refreshShell: changed });
      });
  }, [personId, passed]);
  return null;
}
