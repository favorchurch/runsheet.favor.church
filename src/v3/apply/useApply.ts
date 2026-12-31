import { createContext, useState, useSyncExternalStore } from 'react';
import type { ApplyClient } from './client';
import { createApplyController, type ApplyController } from './controller';

/** Null where nothing is collected: the workspace then shows no line. */
export const ApplyContext = createContext<ApplyController | null>(null);

/** One controller per visit to a service: another service starts empty. */
export function useApplyController(channelId: number, client: ApplyClient): ApplyController {
  const [held, setHeld] = useState(() => createApplyController({ channelId, client }));
  if (held.channelId !== channelId) setHeld(createApplyController({ channelId, client }));
  return held;
}

export function useApplySnapshot(apply: ApplyController) {
  return useSyncExternalStore(apply.subscribe, apply.getSnapshot, apply.getSnapshot);
}
