import type { PrepClient } from './types';

/** The prep start of one runsheet over the server actions, which authorize every call. Loaded on first use. */
export function connectPrep(channelId: number): PrepClient {
  const actions = () => import('@/server-actions/v3/prep/prepStart');
  return {
    read: async () => (await actions()).readPrepStart(channelId),
    save: async (input) => (await actions()).savePrepStart({ channelId, ...input }),
    undo: async (input) => (await actions()).undoPrepStart({ channelId, ...input }),
  };
}
