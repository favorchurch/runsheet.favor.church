import 'server-only';

import { assertCallerMayWrite, CallerRefused, type CallerWrite } from '@/auth0-hooks/server/callerSession';

/**
 * The message a caller who may not write is answered with, or null for one who may and for the website. Asked before
 * anything is read for comparison, locked or changed, so a refusal is never answered as done.
 */
export function callerRefusal(write: CallerWrite): string | null {
  try {
    assertCallerMayWrite(write);
    return null;
  } catch (error) {
    if (error instanceof CallerRefused) return error.message;
    throw error;
  }
}
