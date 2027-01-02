/**
 * @jest-environment jsdom
 */
import { OVERLAY_KEY, silentStepPending, stepBackSilently } from '@/v3/ui/overlayHistory';
import { sheetClosed } from '../historyStep';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  window.history.replaceState(null, '', '/roster');
});

const settled = async (promise: Promise<void>) => {
  let done = false;
  void promise.then(() => (done = true));
  await Promise.resolve();
  return () => done;
};

describe('waiting for the sheet’s history step', () => {
  it('is nothing when the sheet holds no history entry', () => {
    window.history.replaceState({ other: 1 }, '');
    expect(sheetClosed()).toBeUndefined();
  });

  it('settles when the step back lands', async () => {
    window.history.replaceState({ [OVERLAY_KEY]: 1 }, '');
    const done = await settled(sheetClosed()!);
    expect(done()).toBe(false);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await Promise.resolve();
    expect(done()).toBe(true);
  });

  it('waits for every step still on its way, also of an earlier sheet when this one holds no entry yet', async () => {
    const back = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    window.history.replaceState({ other: 1 }, '');
    stepBackSilently();
    stepBackSilently();
    const done = await settled(sheetClosed()!);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await Promise.resolve();
    expect(done()).toBe(false);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await Promise.resolve();
    expect(done()).toBe(true);
    expect(silentStepPending()).toBe(false);
    expect(sheetClosed()).toBeUndefined();
    back.mockRestore();
  });

  it('does not hold the save when no step ever comes', async () => {
    window.history.replaceState({ [OVERLAY_KEY]: 1 }, '');
    const done = await settled(sheetClosed()!);
    await jest.advanceTimersByTimeAsync(500);
    expect(done()).toBe(true);
  });
});
