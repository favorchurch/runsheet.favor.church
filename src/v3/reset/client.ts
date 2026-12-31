import type {
  PreviewPutBackResult,
  ReadOpenResetResult,
  ReadResetResult,
  StartPutBackResult,
  StartResetResult,
  StepResetResult,
} from '@/lib/v3/reset/types';

/** The server calls of one runsheet's reset and put back: the route binds the server actions, fixtures and tests fake them. */
export interface ResetClient {
  read(): Promise<ReadResetResult>;
  start(input: { requestKey: string; seen: string }): Promise<StartResetResult>;
  step(revision: number): Promise<StepResetResult>;
  previewPutBack(revision: number): Promise<PreviewPutBackResult>;
  startPutBack(input: { revision: number; requestKey: string; seen: string }): Promise<StartPutBackResult>;
  readOpen(): Promise<ReadOpenResetResult>;
}

// Loaded on first use, so the workspace import stays free of server modules.
const actions = () => import('@/server-actions/v3/reset');

export function connectReset(channelId: number): ResetClient {
  return {
    read: async () => (await actions()).readReset({ channelId }),
    start: async (input) => (await actions()).startReset({ channelId, ...input }),
    step: async (revision) => (await actions()).stepReset({ channelId, revision }),
    previewPutBack: async (revision) => (await actions()).previewPutBack({ channelId, revision }),
    startPutBack: async (input) => (await actions()).startPutBack({ channelId, ...input }),
    readOpen: async () => (await actions()).readOpenReset({ channelId }),
  };
}
