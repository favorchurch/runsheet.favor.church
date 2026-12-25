import { useEffect, useRef } from 'react';

/**
 * Drives a fixture screen as a person would, for a state only a click reaches. `step` runs every 100 ms until
 * it returns true. Nothing runs before Next's router has marked the history entry (`__NA`): a dialog opened
 * earlier reloads the page without end.
 */
export function useDrive(step: () => boolean) {
  const latest = useRef(step);
  latest.current = step;
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (window.history.state?.__NA && latest.current()) window.clearInterval(timer);
    }, 100);
    return () => window.clearInterval(timer);
  }, []);
}
