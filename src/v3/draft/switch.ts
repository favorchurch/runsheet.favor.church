import { createContext, useContext } from 'react';

/**
 * Save and Cancel (runsheet 542). Off until every screen and both routes use the draft: while it is
 * false every screen looks, saves and behaves as before, and nothing of a draft reaches the device.
 *
 * No 'use client' on purpose. A server module importing this then fails at build, where a client
 * reference in place of the constant would read as true.
 */
export const SAVE_CANCEL_ON = false;

const SaveCancelContext = createContext<boolean>(SAVE_CANCEL_ON);

/** Tests and fixtures turn it on with `value`. */
export const SaveCancelProvider = SaveCancelContext.Provider;

export function useSaveCancel(): boolean {
  return useContext(SaveCancelContext);
}
