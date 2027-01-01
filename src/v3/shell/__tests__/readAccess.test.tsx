/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';
import { useRefusedRead } from '@/v3/arrival/home/useSavedCopy';
import { sendAsMine } from '@/v3/offline/deviceTurn';
import { ShellContext, type ShellContextValue } from '../ShellContext';
import { ACCESS_ENDED, endAccess, isRefused, keepAccess, newLoadForTests, resetReadAccessForTests, startAccess, takeLayout, takeRead, type ReadAccess } from '../readAccess';

/* Which of two reads is the newer one, by the server's time of each (issue 647). */
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }));

const at = (ms: number) => new Date(Date.UTC(2026, 11, 12) + ms).toISOString();
const first: ReadAccess = { newest: { stamp: 'a', readAt: at(10_000) } };

beforeEach(() => {
  resetReadAccessForTests();
  mockRefresh.mockReset();
});

it.each([
  ['newer', 10_501, false],
  ['newer by less than two clocks may differ', 10_500, true],
  ['of the same time', 10_000, true],
  ['older', 9_000, true],
])('takes a page or a layout with another stamp only when it is newer for sure: %s', (_name, time, refused) => {
  expect(isRefused(first, 'b', at(time))).toBe(refused);
  expect(takeRead(first, 'b', at(time))).toMatchObject({ revokedBy: refused ? 'a' : 'b', newest: { stamp: refused ? 'a' : 'b' } });
  const layout = takeLayout(first, 'b', at(time));
  expect(layout.newest?.stamp).toBe(refused ? 'a' : 'b');
  expect(layout.layoutRefused).toBe(refused || undefined);
});

it('refuses another stamp without a time, and takes the same stamp whatever its time', () => {
  expect(isRefused(first, 'b', undefined)).toBe(true);
  expect(isRefused(first, 'a', at(0))).toBe(false);
  // An older read does not make the newest one older.
  expect(takeRead(first, 'a', at(0))).toBe(first);
  expect(takeRead(first, 'a', at(20_000)).newest?.readAt).toBe(at(20_000));
});

it('never leaves ACCESS_ENDED but by a new load', () => {
  const ended = endAccess();
  keepAccess(first);
  keepAccess(takeRead(first, 'b', at(99_000)));
  expect(takeRead(first, 'b', at(99_000)).revokedBy).toBe(ACCESS_ENDED);
  expect(takeLayout(ended, 'b', at(99_000)).revokedBy).toBe(ACCESS_ENDED);
  expect(startAccess('b', at(99_000)).revokedBy).toBe(ACCESS_ENDED);
  newLoadForTests();
  expect(startAccess('b', at(99_000))).toEqual({ newest: { stamp: 'b', readAt: at(99_000) } });
});

it('ends the document for a page read for another person, and only for that', () => {
  const [rina, narrowed, bea] = ['rina.all', 'rina.less', 'bea.all'];
  const was: ReadAccess = { newest: { stamp: rina, readAt: at(10_000) } };
  expect(takeRead(was, narrowed, at(20_000)).revokedBy).toBe(narrowed);
  expect(takeRead(was, bea, at(20_000)).revokedBy).toBe(ACCESS_ENDED);
  // Older than the newest read: refused, as any other.
  expect(takeRead(was, bea, at(9_000)).revokedBy).toBe(rina);
  // A load that confirmed nobody goes by its reads alone.
  expect(takeRead({}, bea, at(20_000)).revokedBy).toBe(bea);
});

it('ends the document for a layout read for another person, and only for that', () => {
  const [rina, narrowed, bea] = ['rina.all', 'rina.less', 'bea.all'];
  const was: ReadAccess = { newest: { stamp: rina, readAt: at(10_000) } };
  expect(takeLayout(was, narrowed, at(20_000)).newest?.stamp).toBe(narrowed);
  expect(takeLayout(was, bea, at(20_000)).revokedBy).toBe(ACCESS_ENDED);
  expect(takeLayout(was, bea, at(9_000))).toMatchObject({ revokedBy: rina, layoutRefused: true });
});

it.each([
  ['a layout of another person', () => keepAccess(takeLayout({ newest: { stamp: 'rina.all', readAt: at(1) } }, 'bea.all', at(20_000))), 0],
  ['a page of another person, and another read before the commit', () => keepAccess(takeLayout(takeRead({ newest: { stamp: 'rina.all', readAt: at(1) } }, 'bea.all', at(20_000)), 'bea.all', at(30_000))), 0],
  // As after an access check that failed: what waits is still this person's.
  ['the sign-in screen', () => void endAccess(), 1],
])('ended by %s, a document sends what still waited %#', async (_name, end, sent) => {
  end();
  expect(startAccess('rina.all', at(99_000)).revokedBy).toBe(ACCESS_ENDED);
  const send = jest.fn(async () => undefined);
  void sendAsMine(send);
  expect(send).toHaveBeenCalledTimes(sent);
});

it('starts a shell from the newest read known, and learns nothing from one with the stamp of the layout', () => {
  keepAccess(first);
  expect(startAccess('a', at(0)).revokedBy).toBeUndefined();
  expect(startAccess('b', at(0))).toMatchObject({ revokedBy: 'a', layoutRefused: true });
  expect(startAccess('b', at(20_000))).toEqual({ newest: { stamp: 'b', readAt: at(20_000) } });
});

it('asks again a moment later when the answer is refused too, once for each answer, and stops when it is not', () => {
  jest.useFakeTimers();
  const Page = ({ readAt }: { readAt: string }) => <p>{useRefusedRead('b', readAt) ? 'shapes' : 'page'}</p>;
  const page = (time: number) => (
    <ShellContext.Provider value={first as unknown as ShellContextValue}>
      <Page readAt={at(time)} />
    </ShellContext.Provider>
  );
  const view = render(page(9_000));
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  act(() => jest.advanceTimersByTime(60_000));
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  view.rerender(page(10_200));
  expect(view.container.textContent).toBe('shapes');
  act(() => jest.advanceTimersByTime(999));
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  act(() => jest.advanceTimersByTime(60_000));
  expect(mockRefresh).toHaveBeenCalledTimes(2);
  view.rerender(page(11_300));
  expect(view.container.textContent).toBe('page');
  act(() => jest.advanceTimersByTime(60_000));
  expect(mockRefresh).toHaveBeenCalledTimes(2);
  jest.useRealTimers();
});
