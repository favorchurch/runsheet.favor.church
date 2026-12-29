import type { ReactNode } from 'react';
import '@/v3/workspace/workspace.css';
import '@/v3/actions/actions.css';
import '@/v3/arrival/runsheet/saved.css';
import { RunsheetStage } from '@/v3/arrival/runsheet/RunsheetStage';

/** Issue 624: above the loading states, the copy of the service this tab opened earlier today shows while it is read. */
export default function RunsheetTabLayout({ children }: { children: ReactNode }) {
  return <RunsheetStage>{children}</RunsheetStage>;
}
