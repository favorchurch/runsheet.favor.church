/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, renderHook, screen } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { UpdatePrompt } from '@/v3/recovery/UpdatePrompt';
import { useLiveNavigation } from '../useLiveNavigation';

jest.mock('@/v3/draft/device/store', () => ({ getDraftDevice: () => new Promise(() => undefined) }));

const gone = () => new UnrecognizedActionError('Server Action "abc" was not found on the server.');
const settle = () => act(async () => { await Promise.resolve(); });
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const show = (read: () => Promise<never>) =>
  renderHook(({ path }) => useLiveNavigation(read, 'MNL', undefined, path, true), { initialProps: { path: '/services' } });
const reload = () => screen.queryByRole('button', { name: 'Reload' });

beforeEach(() => {
  jest.useFakeTimers();
  resetAppUpdateForTests();
});
afterEach(() => {
  jest.useRealTimers();
  resetAppUpdateForTests();
});

it('stops asking and offers a reload once this tab is older than the app', async () => {
  const read = jest.fn(async (): Promise<never> => { throw gone(); });
  render(<UpdatePrompt />);
  const hook = show(read);
  await settle();
  expect(reload()).toBeInTheDocument();
  expect(hook.result.current).toEqual({ nav: null, answer: 'failed' });

  await wait(10 * 60_000);
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  hook.rerender({ path: '/roster' });
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
});

it('offers the reload when the answer comes after the page was left', async () => {
  let fail: (error: unknown) => void = () => undefined;
  const read = jest.fn(() => new Promise<never>((_, reject) => { fail = reject; }));
  render(<UpdatePrompt />);
  const hook = show(read);
  await settle();
  hook.unmount();
  await act(async () => fail(gone()));
  expect(reload()).toBeInTheDocument();
});

it('keeps asking after any other failure, and offers no reload', async () => {
  const read = jest.fn(async (): Promise<never> => { throw new Error('down'); });
  render(<UpdatePrompt />);
  show(read);
  await settle();
  await wait(15_000);
  await wait(15_000);
  expect(read).toHaveBeenCalledTimes(3);
  expect(reload()).not.toBeInTheDocument();
});
