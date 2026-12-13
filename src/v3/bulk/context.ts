'use client';

import { createContext, useContext } from 'react';
import type { TeamViewId } from '@/v3/workspace/model';

/**
 * What the workspace tells the grid about the visit (SPEC 13.5, 13.6): the team view chosen with the
 * View button (one selection for Timeline and Bulk edit), the campus time row of a running service,
 * and whether the device is offline (for the cell bar's save state).
 */
export interface BulkGridContextValue {
  view: TeamViewId;
  /** Running service: the time row goes before this row index. */
  now: { before: number; text: string } | null;
  offline: boolean;
}

export const BulkGridContext = createContext<BulkGridContextValue>({ view: 'all', now: null, offline: false });

export const useBulkGridContext = () => useContext(BulkGridContext);
