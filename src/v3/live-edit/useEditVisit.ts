'use client';

import { useState } from 'react';
import type { ServicePhase } from './lifecycle';

interface Visit {
  serviceId: number;
  on: boolean;
}

export interface EditVisit {
  /** A planner who tapped Finish editing on a running service: no edit controls until Edit is tapped. */
  readFirst: boolean;
  /** Editing was turned on for this visit to this service. */
  editing: boolean;
  /** Edit (true) and Finish editing (false). Does nothing for someone who cannot edit. */
  setEditing: (on: boolean) => void;
}

/**
 * The edit visit (SPEC 13.4): whether a planner has editing on for a running service. It is client
 * state for one visit to one service and is never stored. Editing starts on, during a service too
 * (Rico, 2026-12-20: planners must be able to edit while the service runs). Finish editing turns it
 * off for this visit only; a different service starts on again. Who may edit is unchanged:
 * `canEdit` is the runsheet's edit right, and someone without it never edits.
 */
export function useEditVisit({
  serviceId,
  canEdit,
  phase,
  initialEditing = true,
}: {
  serviceId: number;
  canEdit: boolean;
  phase: ServicePhase;
  /** Fixtures only: start reading (false). Ignored for someone who cannot edit. */
  initialEditing?: boolean;
}): EditVisit {
  const [visit, setVisit] = useState<Visit>(() => ({ serviceId, on: initialEditing }));

  // Adjusted while rendering, so a new service never paints a frame with the wrong controls.
  const current = visit.serviceId === serviceId ? visit : { serviceId, on: true };
  if (current !== visit) setVisit(current);

  const editing = canEdit && current.on;
  return {
    readFirst: canEdit && phase === 'running' && !editing,
    editing,
    setEditing: (on) => {
      if (!canEdit) return;
      setVisit({ serviceId, on });
    },
  };
}
