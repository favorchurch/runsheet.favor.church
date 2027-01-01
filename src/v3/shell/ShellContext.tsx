'use client';

import { createContext, useContext, useEffect } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { LiveNavScope } from './liveNavigation';
import type { DestinationId } from './destinations';
import type { NewestRead } from './readAccess';
import type { ConfirmedPerson } from './confirmedPerson';
import type { RosterCountReports } from './useRosterCount';
import type { ShellUser } from './shellUser';

/** The confirmed person, with the stamp of what they may see. A saved copy is read and kept for exactly this. */
export type ShellPerson = ConfirmedPerson & { accessStamp?: string | null };

export interface ShellContextValue {
  user: ShellUser;
  /** Who the gate let in on this load, or null while that is not known (and in fixtures). */
  confirmed?: ShellPerson | null;
  /**
   * Set once a read of this load was made with other access than the gate confirmed, to the stamp of the newest
   * read: what was saved on the device before no longer stands, until the app is loaded again. ACCESS_ENDED is
   * final for this document, and no read matches it.
   */
  revokedBy?: string;
  /** The newest read, by the server's time of it. */
  newest?: NewestRead;
  /** Takes a read's stamp and the server's time of it. One that is not newer than the newest read is refused. */
  revoke?: (stamp: string | null, readAt?: string) => void;
  /** Opens the Account sheet. Focus returns to whatever opened it. */
  openAccount: () => void;
  /** A page that knows better than its path which destination is current (a template). Null clears it. */
  setDestination?: (id: DestinationId | null) => void;
  setLiveNavScope?: (scope: LiveNavScope | null) => void;
  /** Where a page that read the person's roster says how many requests still need a response (issue 654). */
  rosterCount?: RosterCountReports;
}

export const ShellContext = createContext<ShellContextValue | null>(null);

/** Shell state for page headers inside AppShell. Null outside the shell (sign-in, fixtures). */
export function useShell(): ShellContextValue | null {
  return useContext(ShellContext);
}

/**
 * Marks a destination current while the calling page is open, over the one its path gives (SPEC
 * 13.1: a template's workspace keeps Services highlighted). Undefined leaves the path's choice.
 */
export function useShellDestination(id: DestinationId | undefined): void {
  const setDestination = useShell()?.setDestination;
  useEffect(() => {
    if (!setDestination || id === undefined) return;
    setDestination(id);
    return () => setDestination(null);
  }, [setDestination, id]);
}

/** Scope the shortcut without changing routes or affecting service access. */
export function useShellLiveNavScope(path: string, campus: RunsheetCampusCode | null, serviceId?: number, discover?: boolean, held?: boolean): void {
  const setScope = useShell()?.setLiveNavScope;
  useEffect(() => {
    if (!setScope || held) return;
    setScope({ path, campus, serviceId, ...(discover ? { discover: true } : {}) });
    return () => setScope(null);
  }, [setScope, path, campus, serviceId, discover, held]);
}

const NO_LIVE: readonly number[] = [];

/** The services running now on the shell's last verified read (empty outside the shell). */
export const LiveServicesContext = createContext<readonly number[]>(NO_LIVE);

export function useLiveServiceIds(): readonly number[] {
  return useContext(LiveServicesContext);
}
