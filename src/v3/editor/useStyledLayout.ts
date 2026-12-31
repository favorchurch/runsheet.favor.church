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

/** Styles still on their way by then no longer keep the Table back: a stalled request may never end. */
const STYLES_WAIT_MS = 5_000;

/**
 * The layout of an editing host. Its editor and grid styles load with the editing feature (the route page only
 * loads the workspace's), and a Table asked for before they are there waits for them: Cards stay on screen, so the
 * Table is never seen without its styles (issue 545). `layoutWaiting` is true in between. Styles that cannot
 * be read, or do not come, do not keep the Table away.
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
      wanted.current = null;
      setLayout(next);
      setWaiting(false);
    };
    if (next !== 'bulk' || ready) return show();
    setWaiting(true);
    // The first of the two shows it; the other finds it shown.
    void loadStyles().then(show);
    window.setTimeout(() => {
      // Waited for once: the next press does not wait again. After a failure it asks again.
      if (loading) ready = true;
      show();
    }, STYLES_WAIT_MS);
  }, []);

  return { layout, onLayoutChange: choose, layoutWaiting: waiting };
}
