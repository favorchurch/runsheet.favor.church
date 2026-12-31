import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { askToLeave, leaveOverlays, wouldLose } from './guard';

/**
 * The app router, asking before push and replace lose unsaved changes. Back and forward are history steps,
 * which the guard catches itself.
 */
export function guardRouter(router: AppRouterInstance): AppRouterInstance {
  const guarded =
    (go: AppRouterInstance['push']): AppRouterInstance['push'] =>
    (href, options) => {
      if (!wouldLose(href)) {
        go(href, options);
        return;
      }
      askToLeave(() => {
        leaveOverlays();
        go(href, options);
      }, href);
    };
  return { ...router, push: guarded(router.push), replace: guarded(router.replace) };
}
