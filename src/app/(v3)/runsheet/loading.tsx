import '@/v3/workspace/workspace.css';
import '@/v3/runsheet-tab/runsheet-tab.css';
import { RunsheetTabSkeleton } from '@/v3/runsheet-tab/states';

export default function RunsheetTabLoading() {
  return <RunsheetTabSkeleton />;
}
