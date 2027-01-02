/**
 * @jest-environment jsdom
 *
 * The wait for a step of the history that the Songs tests share (issue 669). It is loaded before each test, so
 * that without it every test fails on its own.
 */
export {};

let stepped: (action: () => void, limit?: number) => Promise<void>;
const { history } = window;
const late = (method: 'back' | 'go', ms = 200) => {
  const original = history[method].bind(history) as (delta?: number) => void;
  return jest.spyOn(history, method).mockImplementation((delta?: number) => void setTimeout(() => original(delta), ms));
};

beforeEach(() => {
  ({ stepped } = jest.requireActual<{ stepped: typeof stepped }>('../fixtures/steps'));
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
  late('go');
  // As the leave guard does it: nothing after it hears the step.
  const guard = jest.fn((event: Event) => {
    event.stopImmediatePropagation();
    history.go(1);
  });
  window.addEventListener('popstate', guard, { once: true, capture: true });
  await stepped(() => history.back());
  expect(guard).toHaveBeenCalledTimes(1);
  expect(window.location.pathname).toBe('/two');
});

it('waits for a step that the app asks for a moment after another landed', async () => {
  late('back', 60);
  window.addEventListener('popstate', () => void setTimeout(() => history.go(1), 60), { once: true });
  await stepped(() => history.back());
  expect(window.location.pathname).toBe('/two');
});

it('says so when a step never lands, and leaves the history as it was', async () => {
  const back = jest.spyOn(history, 'back').mockImplementation(() => undefined);
  await expect(stepped(() => history.back(), 100)).rejects.toThrow('1 steps of the history were asked for and 0 landed within 100 ms.');
  expect(history.back).toBe(back);
});
