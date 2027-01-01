import { signOutUnderWay } from '@/v3/offline/deviceTurn';

/**
 * Loads the current address afresh, as a new document. A slow Sign out that has not left yet is asked for again
 * instead, so that the load does not take its place. On its own, so that a test can stand in for it.
 */
export function loadAgain(): void {
  const signOut = signOutUnderWay();
  if (signOut) window.location.assign(signOut);
  else window.location.reload();
}
