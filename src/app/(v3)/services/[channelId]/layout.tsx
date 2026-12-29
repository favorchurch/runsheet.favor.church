import type { ReactNode } from 'react';
import '@/v3/workspace/workspace.css';
import '@/v3/actions/actions.css';
import '@/v3/arrival/runsheet/saved.css';
import { isChannelId } from '@/v3/arrival/runsheet/channelId';
import { RunsheetStage } from '@/v3/arrival/runsheet/RunsheetStage';

/** Issue 624: above the loading state, the copy of this runsheet kept on the device shows while it is read. */
export default async function ServiceWorkspaceLayout({ params, children }: { params: Promise<{ channelId: string }>; children: ReactNode }) {
  const { channelId } = await params;
  // An address that is no channel id has no copy (0 names none).
  return <RunsheetStage channelId={isChannelId(channelId) ? Number(channelId) : 0}>{children}</RunsheetStage>;
}
