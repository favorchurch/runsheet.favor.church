import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorkspaceLayout } from '@/v3/workspace/ServiceWorkspace';

/** The editor and grid styles are in the page. They stay there, so one load serves every runsheet of the visit. */
let ready = false;
let loading: Promise<void> | null = null;

/** Settles once the styles are in the page, or could not be read. The next call after a failure tries again. */
export function loadStyles(): Promise<void> {
  loading ??= import('./styles').then(
    () => {
      ready = true;
    },
    () => {
      loading = null;
    },
  );
  return loading;
}

/**
 * The layout of an editing host. Its editor and grid styles load with the editing feature (the route page only
 * loads the workspace's), and a Table asked for before they are there waits for them: Cards stay on screen, so the
 * Table is never seen without its styles (issue 545). `waiting` is true in between. Styles that cannot be read do
 * not keep the Table away.
 */
export function useStyledLayout(initial: () => WorkspaceLayout) {
  const [layout, setLayout] = useState<WorkspaceLayout>(initial);
  const [waiting, setWaiting] = useState(false);
  /** The latest choice, or null once this host is gone: an earlier one still waiting does nothing. */
  const wanted = useRef<object | null>(null);
  useEffect(() => {
    void loadStyles();
    return () => {
      wanted.current = null;
    };
  }, []);

  const choose = useCallback((next: WorkspaceLayout) => {
    const choice = {};
    wanted.current = choice;
    const show = () => {
      if (wanted.current !== choice) return;
      setLayout(next);
      setWaiting(false);
    };
    if (next !== 'bulk' || ready) return show();
    setWaiting(true);
    void loadStyles().then(show);
  }, []);

  return { layout, onLayoutChange: choose, layoutWaiting: waiting };
}
