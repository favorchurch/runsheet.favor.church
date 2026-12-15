'use client';

import { useCallback, useRef, useState } from 'react';
import {
  applyResult,
  NOT_SENT,
  type MyAssignment,
  type RespondToAssignmentResult,
  type ResponseUi,
  type RosterResponse,
} from './model';

export type RespondFn = (input: {
  attendanceId: number;
  response: RosterResponse;
  reasonValueId?: number | null;
}) => Promise<RespondToAssignmentResult>;

export interface AssignmentResponses {
  assignments: MyAssignment[];
  /** Sending or failed state per attendance id. Absent means settled. */
  ui: Record<number, ResponseUi>;
  /** Sends one response. Ignored while that assignment already has one in flight. Resolves true when Rock took it. */
  send: (attendanceId: number, response: RosterResponse, reasonValueId?: number | null) => Promise<boolean>;
  /** Sends the failed response again, with the same reason. */
  retry: (attendanceId: number) => Promise<boolean>;
}

/**
 * Holds the person's assignments and their response states. Nothing reads as confirmed until
 * Rock's read-back says so; a failed send keeps the previous status and offers Try again.
 */
export function useAssignmentResponses(
  initial: MyAssignment[],
  respond: RespondFn,
  initialUi: Record<number, ResponseUi> = {},
): AssignmentResponses {
  const [assignments, setAssignments] = useState(initial);
  const [ui, setUi] = useState<Record<number, ResponseUi>>(initialUi);
  const inFlight = useRef(new Set<number>());
  const uiRef = useRef(ui);
  uiRef.current = ui;

  const send = useCallback(
    async (attendanceId: number, response: RosterResponse, reasonValueId: number | null = null) => {
      if (inFlight.current.has(attendanceId)) return false;
      inFlight.current.add(attendanceId);
      setUi((prev) => ({ ...prev, [attendanceId]: { phase: 'sending', response, reasonValueId } }));

      let result: RespondToAssignmentResult;
      try {
        result = await respond({ attendanceId, response, reasonValueId });
      } catch {
        result = { success: false, status: null, declineReasonId: null, error: NOT_SENT };
      } finally {
        inFlight.current.delete(attendanceId);
      }

      setAssignments((prev) => prev.map((a) => (a.attendanceId === attendanceId ? applyResult(a, result) : a)));
      setUi((prev) => {
        const { [attendanceId]: _settled, ...rest } = prev;
        if (result.success) return rest;
        return { ...rest, [attendanceId]: { phase: 'failed', response, reasonValueId, error: result.error || NOT_SENT } };
      });
      return result.success;
    },
    [respond],
  );

  const retry = useCallback(
    async (attendanceId: number) => {
      const failed = uiRef.current[attendanceId];
      if (failed?.phase !== 'failed') return false;
      return send(attendanceId, failed.response, failed.reasonValueId);
    },
    [send],
  );

  return { assignments, ui, send, retry };
}
