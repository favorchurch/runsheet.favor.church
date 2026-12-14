'use client';

import { createContext, useContext } from 'react';
import type { ShellUser } from './shellUser';

export interface ShellContextValue {
  user: ShellUser;
  /** Opens the Account sheet. Focus returns to whatever opened it. */
  openAccount: () => void;
}

export const ShellContext = createContext<ShellContextValue | null>(null);

/** Shell state for page headers inside AppShell. Null outside the shell (sign-in, fixtures). */
export function useShell(): ShellContextValue | null {
  return useContext(ShellContext);
}
