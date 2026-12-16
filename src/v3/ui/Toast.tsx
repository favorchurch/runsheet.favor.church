'use client';

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { enterToast, exitToast, ghostOut, uiMotion } from './uiMotion';

/**
 * Toast (SPEC 14.3 C11): rises 20 px from 96% when it shows and leaves down 12 px when it is
 * removed. Polite live region. An action inside it (Undo) keeps a 44 by 44 target.
 */
export function Toast({ children, action }: { children: ReactNode; action?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const handle = enterToast(uiMotion, ref.current);
    return handle.cancel;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Removing a toast unmounts it, so its exit plays on a copy once React has taken the toast out.
  useEffect(() => {
    const toast = ref.current;
    const host = toast?.parentElement;
    return () => {
      if (toast && !toast.isConnected) ghostOut(toast, host, (ghost) => exitToast(uiMotion, ghost));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={ref} role="status" aria-live="polite" className="v3-toast">
      <span>{children}</span>
      {action}
    </div>
  );
}
