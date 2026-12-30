/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { DEVICE_TURN_KEY, deviceMoved, endDocument, holdDevice, mayUseDevice, newDocumentForTests, noteLoad, leaveDevice, passDevice, resetDeviceTurnForTests, watchDevice, whenTurnSettled } from '../deviceTurn';
import { OfflineStore, createMemoryArea } from '../store';
import { loadAgain } from '@/v3/shell/loadAgain';

/* Whether a tab learns that the device copy changed hands in another one (issue 647). */
type Tab = { store: OfflineStore; support: typeof import('../OfflineSupport') };
const area = createMemoryArea();
/** Another tab: its own modules, on the same device. */
function openTab(): Tab {
  let tab!: Tab;
  jest.isolateModules(() => {
    const storeModule = jest.requireActual<typeof import('../store')>('../store');
    const store = new storeModule.OfflineStore(area);
    jest.doMock('../store', () => ({ ...storeModule, getOfflineStore: async () => store }));
    tab = { store, support: jest.requireActual<typeof import('../OfflineSupport')>('../OfflineSupport') };
  });
  return tab;
}

afterEach(() => void jest.restoreAllMocks());
beforeEach(async () => {
  resetDeviceTurnForTests();
  window.localStorage.clear();
  window.sessionStorage.clear();
  const here = new OfflineStore(area);
  await here.clear(false);
  holdDevice();
  await here.ensureIdentity(4021);
});

it('is not moved by the same person in another tab', async () => {
  await openTab().store.ensureIdentity(4021);
  expect(deviceMoved()).toBe(false);
});

it('is moved by another person, whose id is not in the value', async () => {
  await openTab().store.ensureIdentity(5150);
  expect(deviceMoved()).toBe(true);
  expect(window.localStorage.getItem(DEVICE_TURN_KEY)).toMatch(/^[0-9a-z]+-[0-9a-z]+$/);
  expect(window.localStorage.getItem(DEVICE_TURN_KEY)).not.toContain('5150');
  // For good: only the next load takes the turn.
  expect([holdDevice(), holdDevice()]).toEqual([false, false]);
  // What the full load does before it leaves.
  noteLoad(window.localStorage.getItem(DEVICE_TURN_KEY));
  newDocumentForTests();
  expect(holdDevice()).toBe(true);
});

const startedAt = (time: number) => window.localStorage.setItem(DEVICE_TURN_KEY, `${Math.round(time).toString(36)}-x`);

it.each([[1000, false], [-1000, true]])('lets the person of the load in by when the turn started (%i ms), and at the next load anyway', (after, stands) => {
  resetDeviceTurnForTests();
  startedAt(performance.timeOrigin + after);
  expect(holdDevice()).toBe(stands);
  newDocumentForTests();
  expect(holdDevice()).toBe(true);
});

it('does not hold the kept HTML of the offline page to the time of its load', () => {
  resetDeviceTurnForTests();
  startedAt(performance.timeOrigin + 1000);
  expect(holdDevice(false)).toBe(true);
});

it('does not take the first turn of a device for a change', () => {
  resetDeviceTurnForTests();
  holdDevice();
  newDocumentForTests();
  // Another tab, loaded before that turn was written.
  expect(holdDevice()).toBe(true);
  expect(window.sessionStorage).toHaveLength(0);
});

describe('waiting for a sign-out to leave', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => void jest.useRealTimers());

  it.each([
    ['a turn of long ago', -60_000, 0],
    ['a turn of now', 0, 2_500],
    ['a turn of a second ago', -1_000, 1_500],
    ['a turn from a clock that was ahead', 3_600_000, 2_500],
  ])('counts from the start of %s', (_name, start, wait) => {
    startedAt(Date.now() + start);
    const done = jest.fn();
    whenTurnSettled(done);
    if (wait > 0) {
      jest.advanceTimersByTime(wait - 1);
      expect(done).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
    }
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('gives a turn that starts meanwhile its own time, and stops when told', () => {
    const done = jest.fn();
    passDevice();
    whenTurnSettled(done);
    jest.advanceTimersByTime(2_000);
    passDevice();
    jest.advanceTimersByTime(2_499);
    expect(done).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
    passDevice();
    whenTurnSettled(done)();
    jest.advanceTimersByTime(10_000);
    expect(done).toHaveBeenCalledTimes(1);
  });
});

it('claims, reads and keeps nothing for a document that has ended', async () => {
  const store = new OfflineStore(area);
  endDocument();
  expect(mayUseDevice()).toBe(false);
  expect(await store.currentPersonId()).toBeNull();
  await store.writeCopy(4021, 'view|tab', {});
  await store.ensureIdentity(5150);
  expect(await area.keys('plans')).toEqual([]);
  expect(await openTab().store.currentPersonId()).toBe(4021);
});

it('leaves no owner behind when a sign-out falls between the check and the write of a claim', async () => {
  const other = openTab();
  await area.clear('meta');
  const put = area.put.bind(area);
  jest.spyOn(area, 'put').mockImplementationOnce(async (...given) => {
    await other.support.clearOfflineData();
    await put(...given);
  });
  expect(await new OfflineStore(area).ensureIdentity(4021)).toBe(false);
  expect(await area.keys('meta')).toEqual([]);
});

it('takes no claim of the next person away when its own came too late', async () => {
  const next = openTab();
  await area.clear('meta');
  const put = area.put.bind(area);
  const get = area.get.bind(area);
  jest.spyOn(area, 'put').mockImplementationOnce(async (...given) => {
    await next.support.clearOfflineData();
    await put(...given);
    // The next person's claim follows it.
    await next.store.ensureIdentity(5150);
  });
  await new OfflineStore(area).ensureIdentity(4021);
  expect(await get('meta', 'identity')).toEqual({ personId: 5150 });
});

it('does not let a claim that waited take the device from the next person', async () => {
  const next = openTab().store;
  const held = area.get.bind(area);
  jest.spyOn(area, 'get').mockImplementationOnce(async (store, key) => {
    await next.ensureIdentity(5150);
    return held(store, key) as never;
  });
  await new OfflineStore(area).ensureIdentity(4021);
  expect(await next.currentPersonId()).toBe(5150);
});

it('is moved by a sign-out in another tab at once, before the store has answered', () => {
  void openTab().support.clearOfflineData();
  expect(deviceMoved()).toBe(true);
});

it('is moved when the browser cleared the site', () => {
  window.localStorage.clear();
  expect(deviceMoved()).toBe(true);
});

it('does not disturb the tab that signs out until the browser brings it back', () => {
  const { clearThenSignOut } = jest.requireActual<typeof import('../OfflineSupport')>('../OfflineSupport');
  const moved = jest.fn();
  const stop = watchDevice(moved);
  render(<a href="#out" onClick={clearThenSignOut}>Sign out</a>);
  fireEvent.click(screen.getByText('Sign out'));
  window.dispatchEvent(new Event('focus'));
  expect(moved).not.toHaveBeenCalled();
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  expect(moved).toHaveBeenCalledTimes(1);
  stop();
});

it('asks for a slow Sign out again in place of a load, until the browser brings the page back', () => {
  // An address with a hash, as jsdom goes nowhere else.
  const stop = watchDevice(() => undefined);
  leaveDevice('#signed-out');
  loadAgain();
  expect(window.location.hash).toBe('#signed-out');

  window.history.replaceState(null, '', '/');
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  loadAgain();
  expect(window.location.hash).toBe('');
  stop();
});

it('claims nothing it cannot tell when the browser refuses storage', () => {
  const refuse = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('SecurityError');
  });
  expect(deviceMoved()).toBe(false);
  refuse.mockRestore();
});
