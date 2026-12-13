'use client';

import { useState } from 'react';
import type { ServicePhase } from './lifecycle';

interface Visit {
  serviceId: number;
  phase: ServicePhase;
  on: boolean;
  /** This visit has already seen the service running: it can only be read first, never started. */
  seenRunning: boolean;
}

export interface EditVisit {
  /** A planner reading a running service: no edit controls until Edit is tapped. */
  readFirst: boolean;
  /** Editing was turned on for this visit to this service. */
  editing: boolean;
  /** Edit (true) and Finish editing (false). Does nothing for someone who cannot edit. */
  setEditing: (on: boolean) => void;
}

/**
 * The edit visit (SPEC 13.4): whether a planner turned editing on for a running service. It is
 * client state for one visit to one service and is never stored. It starts off; a different
 * service starts off again (editing never carries over), and leaving the workspace drops it with
 * the component. A service that starts while its planner has it open and is editing keeps editing
 * on (R9), so nothing is taken away under them; reading applies from the next visit.
 */
export function useEditVisit({
  serviceId,
  canEdit,
  phase,
  initialEditing = false,
}: {
  serviceId: number;
  canEdit: boolean;
  phase: ServicePhase;
  /** Fixtures only: start with editing on. Ignored for someone who cannot edit. */
  initialEditing?: boolean;
}): EditVisit {
  const [visit, setVisit] = useState<Visit>(() => ({ serviceId, phase, on: canEdit && initialEditing, seenRunning: phase === 'running' }));

  // Adjusted while rendering, so a new service or a service that just started never paints a frame
  // with the wrong controls.
  let current = visit;
  if (visit.serviceId !== serviceId) {
    current = { serviceId, phase, on: false, seenRunning: phase === 'running' };
  } else if (visit.phase !== phase) {
    // Only a start seen during this visit keeps editing on; a clock that wobbles back across the
    // start (a device a minute behind the server) never turns editing on by itself.
    const started = phase === 'running' && !visit.seenRunning && visit.phase === 'upcoming';
    current = { serviceId, phase, on: visit.on || started, seenRunning: visit.seenRunning || phase === 'running' };
  }
  if (current !== visit) setVisit(current);

  const editing = canEdit && current.on;
  return {
    readFirst: canEdit && phase === 'running' && !editing,
    editing,
    setEditing: (on) => {
      if (!canEdit) return;
      setVisit((prev) => ({ ...(prev.serviceId === serviceId ? prev : { serviceId, phase, seenRunning: phase === 'running' }), on }));
    },
  };
}
