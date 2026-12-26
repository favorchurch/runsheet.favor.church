/**
 * @jest-environment jsdom
 */
import { render } from '@testing-library/react';
import { useLeaveGuard } from '../useLeaveGuard';

/* WebKit can put an entry's scroll back late and leave the page at the top (runsheet 542). */

function Screen({ dirty }: { dirty: boolean }) {
  const guard = useLeaveGuard({ dirty, save: async () => true, discard: () => undefined, dialog: () => null });
  return <>{guard.dialog}</>;
}

it('turns the browser’s own scroll restore off only while something is unsaved', () => {
  window.history.scrollRestoration = 'auto';
  const view = render(<Screen dirty={false} />);
  expect(window.history.scrollRestoration).toBe('auto');
  view.rerender(<Screen dirty />);
  expect(window.history.scrollRestoration).toBe('manual');
  view.rerender(<Screen dirty={false} />);
  expect(window.history.scrollRestoration).toBe('auto');
  view.rerender(<Screen dirty />);
  view.unmount();
  expect(window.history.scrollRestoration).toBe('auto');
});
