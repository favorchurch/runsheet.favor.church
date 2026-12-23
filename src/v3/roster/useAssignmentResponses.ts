'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createHoldGate, type HoldGate } from '@/v3/motion';
import { applyResult, type MyAssignment, type RespondToAssignmentResult, type ResponseUi, type RosterResponse } from './model';
import { canRetry, NOT_SENT } from './responseMessages';

export type RespondFn = (input: {
  attendanceId: number;
  response: RosterResponse;
  reasonValueId?: number | null;
}) => Promise<RespondToAssignmentResult>;

/** How long the confirmation toast stays. */
export const TOAST_MS = 5000;

/** What the toast says once Rock has taken a response (SPEC 14.7). */
export function confirmedToast(response: RosterResponse): string {
  return response === 'accept' ? 'Accepted. Rock confirmed your response.' : 'Declined. Rock confirmed your response.';
}

export interface AssignmentResponses {
  assignments: MyAssignment[];
  /** Sending or failed state per attendance id. Absent means settled. */
  ui: Record<number, ResponseUi>;
  /** Sends one response. Ignored while that assignment already has one in flight. Resolves true when Rock took it. */
  send: (attendanceId: number, response: RosterResponse, reasonValueId?: number | null) => Promise<boolean>;
  /** Sends the failed response again, with the same reason. */
  retry: (attendanceId: number) => Promise<boolean>;
  /** Shown after Rock confirms a response; never for a failure. */
  toast: string | null;
  /**
   * Holds back what arrives while a finger is on a row or a swiped row is open: Rock's answer and
   * the Sending state wait and apply when it ends (SPEC 14.2).
   */
  gate: HoldGate;
}

/**
 * Holds the person's assignments and their response states. Nothing reads as confirmed until
 * Rock's read-back says so; a failed send keeps the previous status and offers Try again.
 */
export function useAssignmentResponses(
  initial: MyAssignment[],
  respond: RespondFn,
  initialUi: Record<number, ResponseUi> = {},
  initialToast: string | null = null,
): AssignmentResponses {
  const [assignments, setAssignments] = useState(initial);
  // A page refresh hands in a newer read: it replaces the rows, and what is sending or failed stays.
  const [from, setFrom] = useState(initial);
  if (from !== initial) {
    setFrom(initial);
    setAssignments(initial);
  }
  const [ui, setUi] = useState<Record<number, ResponseUi>>(initialUi);
  const [toast, setToast] = useState<string | null>(initialToast);
  const [gate] = useState(createHoldGate);
  const inFlight = useRef(new Set<number>());
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const send = useCallback(
    async (attendanceId: number, response: RosterResponse, reasonValueId: number | null = null) => {
      if (inFlight.current.has(attendanceId)) return false;
      inFlight.current.add(attendanceId);
      const sending: ResponseUi = { phase: 'sending', response, reasonValueId };
      // A row that is springing home shows Sending when it gets there; the request goes now.
      gate.defer(() => {
        setUi((prev) => ({ ...prev, [attendanceId]: sending }));
        uiRef.current = { ...uiRef.current, [attendanceId]: sending };
      });

      let result: RespondToAssignmentResult;
      try {
        result = await respond({ attendanceId, response, reasonValueId });
      } catch {
        result = {
          success: false,
          status: null,
          declineReasonId: null,
          error: NOT_SENT,
          failureKind: 'temporary',
        };
      } finally {
        inFlight.current.delete(attendanceId);
      }

      gate.defer(() => {
        setAssignments((prev) => prev.map((a) => (a.attendanceId === attendanceId ? applyResult(a, result) : a)));
        setUi((prev) => {
          const { [attendanceId]: _settled, ...rest } = prev;
          if (result.success) return rest;
          return {
            ...rest,
            [attendanceId]: {
              phase: 'failed',
              response,
              reasonValueId,
              error: result.error || NOT_SENT,
              failureKind: result.failureKind ?? 'temporary',
            },
          };
        });
        if (result.success) {
          clearTimeout(toastTimer.current);
          setToast(confirmedToast(response));
          toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
        }
      });
      return result.success;
    },
    [respond, gate],
  );

  const retry = useCallback(
    async (attendanceId: number) => {
      const failed = uiRef.current[attendanceId];
      if (failed?.phase !== 'failed' || !canRetry(failed)) return false;
      return send(attendanceId, failed.response, failed.reasonValueId);
    },
    [send],
  );

  return { assignments, ui, send, retry, toast, gate };
}
