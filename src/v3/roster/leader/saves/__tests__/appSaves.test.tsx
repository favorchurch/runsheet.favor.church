/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Toaster } from 'react-hot-toast';
import { PRODUCTION } from '../../fixtureData';
import { appSaves } from '../appSaves';
import { add, fakeServices, flush, MIGS } from '../__fixtures__/fake';

const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  jest.useFakeTimers();
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: jest.fn(), removeEventListener: jest.fn() })) as never;
  appSaves.reset();
});
afterEach(() => {
  jest.useRealTimers();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

it('tells a save that fails after the leader left the grid, until it is dismissed', async () => {
  render(<Toaster />);
  const fake = fakeServices();
  const leave = appSaves.attachScreen();
  await act(async () => {
    appSaves.add({ team: PRODUCTION, change: add(MIGS, 'Camera 2'), services: fake.services });
    await flush();
  });
  act(() => leave());
  await act(() => fake.answer({ ok: false, kind: 'write-failed', error: 'Rock did not accept it.' }));
  await pass(0);
  const message = screen.getByText(/Not added/);
  expect(message).toHaveTextContent(/^Not added: Migs Fernandez · Camera 2 · Sun 20 Dec.*\. Rock did not accept it\./);
  // It does not go on its own.
  await pass(60_000);
  expect(screen.getByText(/Not added/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  await pass(2000);
  expect(screen.queryByText(/Not added/)).not.toBeInTheDocument();
  // Still listed for when they come back.
  expect(appSaves.getSnapshot().failures).toHaveLength(1);
});
