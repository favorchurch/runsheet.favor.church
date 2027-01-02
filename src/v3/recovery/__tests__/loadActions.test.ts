/**
 * @jest-environment jsdom
 */
import { isAppOutdated, isOutdatedAppError, resetAppUpdateForTests } from '../appUpdate';
import { loadActions } from '../loadActions';

const chunkError = () => Object.assign(new Error('Loading chunk 4364 failed.'), { name: 'ChunkLoadError', request: 'https://app.test/_next/static/chunks/4364.js' });
const answer = jest.fn();
const realFetch = global.fetch;

beforeEach(() => {
  resetAppUpdateForTests();
  answer.mockReset();
  global.fetch = answer as unknown as typeof fetch;
});
afterEach(() => {
  global.fetch = realFetch;
  jest.useRealTimers();
});

it('gives what was loaded, and asks the server nothing', async () => {
  await expect(loadActions(async () => ({ save: 1 }))).resolves.toEqual({ save: 1 });
  expect(answer).not.toHaveBeenCalled();
});

it('says the tab is outdated when the file is no longer on the server', async () => {
  answer.mockResolvedValue({ status: 404 });
  const error = await loadActions(() => Promise.reject(chunkError())).catch((thrown) => thrown);
  expect(isOutdatedAppError(error)).toBe(true);
  expect(isAppOutdated()).toBe(true);
  expect(answer).toHaveBeenCalledWith('https://app.test/_next/static/chunks/4364.js', { method: 'HEAD', cache: 'no-store' });
});

it.each([
  ['the file is there', () => Promise.resolve({ status: 200 })],
  ['the server is failing', () => Promise.resolve({ status: 503 })],
  ['there is no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
])('keeps the first error when %s', async (_, reply) => {
  answer.mockImplementation(reply);
  const first = chunkError();
  await expect(loadActions(() => Promise.reject(first))).rejects.toBe(first);
  expect(isAppOutdated()).toBe(false);
});

it('does not wait for a server that never answers', async () => {
  jest.useFakeTimers();
  answer.mockReturnValue(new Promise(() => undefined));
  const first = chunkError();
  const loading = expect(loadActions(() => Promise.reject(first))).rejects.toBe(first);
  await jest.advanceTimersByTimeAsync(5000);
  await loading;
  expect(isAppOutdated()).toBe(false);
});

it('leaves any other failure alone', async () => {
  const other = new Error('Rock did not respond');
  await expect(loadActions(() => Promise.reject(other))).rejects.toBe(other);
  expect(answer).not.toHaveBeenCalled();
});
