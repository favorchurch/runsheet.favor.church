'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { TeamViewId } from '@/v3/workspace/model';
import { createTableHistory, type BulkTools, type TableHistory } from './history';
import type { TableDraft } from './tableDraft';
import type { ZoomStore } from './zoom/zoomStore';

/**
 * What the workspace tells the grid about the visit (SPEC 13.5, 13.6): the team view chosen with the
 * View button (one selection for Timeline and Bulk edit), the campus time row of a running service,
 * and whether the device is offline (for the cell bar's save state). It also holds the table's undo
 * history for the visit (issue 351 B3, B4), where the grid tells the workspace bar which text cell is open (B2) and
 * the table's zoom and Activity pin, which the bar's pills show (Z4, Z5).
 */
export interface BulkGridContextValue {
  view: TeamViewId;
  /** Running service: the time row goes before this row index. */
  now: { before: number; text: string } | null;
  /** Minutes to add to read the plan's times on the clock shown: a Global runsheet on another campus's (issue 543). */
  shift?: number;
  offline: boolean;
  history: TableHistory;
  /** The open text cell, for the bar's format tools; null when none is open. */
  setTools: (tools: BulkTools | null) => void;
  /** The visit's zoom and Activity pin (Z6); a grid without one keeps its own. */
  zoom?: ZoomStore;
  /**
   * Issue 520: the page's blocks above the table, which the grid draws at the start of its own scroller, so they
   * scroll away with it: the service header, then Key roles and the change bar.
   */
  lead?: { header: ReactNode; below: ReactNode };
  /** Issue 543: the prep start, for the bar under the table from 900. */
  prep?: ReactNode;
  /** Short date shown when prep starts on another date than the event (issue 645). */
  prepDay?: string | null;
  /** Inline prep start editor on the first timed activity in Table view (issue 645). */
  prepEdit?: { label: string; onPress: () => void };
  /** Runsheet 542: Save and Cancel. Set for someone who may edit. */
  draft?: TableDraft;
}

export const BulkGridContext = createContext<BulkGridContextValue>({
  view: 'all',
  now: null,
  offline: false,
  history: createTableHistory(),
  setTools: () => undefined,
});

export const useBulkGridContext = () => useContext(BulkGridContext);
