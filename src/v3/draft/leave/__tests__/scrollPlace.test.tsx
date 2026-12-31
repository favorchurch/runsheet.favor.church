/**
 * @jest-environment jsdom
 */
import { act, render } from '@testing-library/react';
import { useLeaveGuard } from '../useLeaveGuard';

/* Back can arrive before the event of the person's last scroll (runsheet 542). */

function Screen() {
  const guard = useLeaveGuard({ dirty: true, save: async () => true, discard: () => undefined, dialog: () => null });
  return <>{guard.dialog}</>;
}

/** The entry's address and state as a Back or Forward leaves them: not a write of the app's own. */
const arrive = (step: number, url: string) =>
  act(() => {
    History.prototype.replaceState.call(window.history, { __v3Step: step }, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
const scrolledTo = (value: number) => Object.defineProperty(window, 'scrollY', { configurable: true, value });

it('puts back the place the page was at when Back was pressed, though no scroll event had come', () => {
  window.scrollTo = jest.fn();
  const go = jest.spyOn(window.history, 'go').mockImplementation(() => undefined);
  window.history.pushState({}, '', '/services');
  window.history.pushState({}, '', '/services/1');
  const here = (window.history.state as Record<string, number>).__v3Step;
  render(<Screen />);

  scrolledTo(500);
  arrive(here - 1, '/services');
  expect(go).toHaveBeenCalledWith(1);
  // The browser puts the other entry's own place back, then the step is undone.
  scrolledTo(0);
  arrive(here, '/services/1');
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, 500);
});
