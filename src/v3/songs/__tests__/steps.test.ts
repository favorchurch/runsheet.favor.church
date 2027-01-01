/**
 * @jest-environment jsdom
 *
 * The wait for a step of the history that the Songs tests share (issue 669).
 */
import { stepped } from '../fixtures/steps';

const LATE_MS = 200;
const { history } = window;
const late = (method: 'back' | 'forward') => {
  const original = history[method].bind(history);
  return jest.spyOn(history, method).mockImplementation(() => void setTimeout(original, LATE_MS));
};

beforeEach(() => {
  history.pushState(null, '', '/one');
  history.pushState(null, '', '/two');
});
afterEach(() => jest.restoreAllMocks());

it('waits for a step that lands late', async () => {
  const back = late('back');
  await stepped(() => history.back());
  expect(window.location.pathname).toBe('/one');
  expect(back).toHaveBeenCalledTimes(1);
  expect(history.back).toBe(back);
});

it('waits for the step that a guard takes back, also when it lands late', async () => {
  late('back');
  late('forward');
  const guard = jest.fn(() => history.forward());
  window.addEventListener('popstate', guard, { once: true });
  await stepped(() => history.back());
  expect(guard).toHaveBeenCalledTimes(1);
  expect(window.location.pathname).toBe('/two');
});

it('says so when a step never lands, and leaves the history as it was', async () => {
  const back = jest.spyOn(history, 'back').mockImplementation(() => undefined);
  await expect(stepped(() => history.back(), 100)).rejects.toThrow('1 steps of the history were asked for and 0 landed within 100 ms.');
  expect(history.back).toBe(back);
});
