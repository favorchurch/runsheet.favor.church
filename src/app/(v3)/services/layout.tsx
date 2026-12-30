import type { ReactNode } from 'react';
import '@/v3/workspace/workspace.css';
import '@/v3/actions/actions.css';
import '@/v3/arrival/runsheet/saved.css';
import { ServiceRunsheetStage } from '@/v3/arrival/runsheet/RunsheetStage';

/**
 * Issue 624: above the loading state, the copy of this runsheet kept on the device shows while it is read.
 *
 * Issue 644: this layout and loading.tsx sit here, not in [channelId], and the Services list is in (list). After a
 * tap Next shows only the first segment that differs from the page left, until the server answers: a Home card's
 * link has a query, and its prefetch is kept without it. So that segment must hold the runsheet's own shapes.
 */
export default function ServiceWorkspaceLayout({ children }: { children: ReactNode }) {
  return <ServiceRunsheetStage>{children}</ServiceRunsheetStage>;
}
