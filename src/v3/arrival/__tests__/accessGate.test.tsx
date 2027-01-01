/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { AppShell } from '@/v3/shell/AppShell';
import { resetReadAccessForTests } from '@/v3/shell/readAccess';
import { AccessGate } from '../AccessGate';
import { RunsheetArrived } from '../runsheet/RunsheetStage';

/*
 * What the gate of a page does with one read after another in the same place, as a refresh gives them (issue 647).
 * What the installed router gives back with Back is in runsheet/__tests__/tapFromHome.test.tsx.
 */
let mockPath = '/roster';
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({ usePathname: () => mockPath, useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock('@/v3/offline/store', () => ({
  ...jest.requireActual('@/v3/offline/store'),
  getOfflineStore: () => new Promise(() => undefined),
}));

const PEOPLE: Record<string, number> = { rina: 4021, bea: 5150 };

/** A page's own state, which a refresh keeps. */
function Typed({ whose }: { whose: string }) {
  const [text, setText] = useState('');
  return (
    <label>
      {`Page of ${whose}`}
      <input value={text} onChange={(event) => setText(event.target.value)} />
    </label>
  );
}

/** The server's time of the nth read, a second after the one before. */
const at = (n: string) => new Date(Date.UTC(2026, 11, 12) + Number(n) * 1000).toISOString();

/** `layoutRead` tells one read of the layout from the next: a refresh has a new one, a tap and Back do not. */
const shell = (children: ReactNode, loadedBy = 'rina', layoutRead = '0') => (
  <AppShell user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }} confirmed={{ personId: PEOPLE[loadedBy.split(/[ .]/)[0]], campuses: ['MNL'], accessStamp: loadedBy }} readAt={at(layoutRead)}>
    {children}
  </AppShell>
);

const go = (address: string) => {
  mockPath = address.split('?')[0];
  window.history.replaceState(null, '', address);
};

beforeEach(() => {
  resetReadAccessForTests();
  mockRefresh.mockReset();
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => null })) as unknown as typeof fetch;
});

describe.each([
  ['a list', '/roster', AccessGate, 'Loading roster'],
  ['a runsheet', '/runsheet', RunsheetArrived, 'Loading the runsheet'],
] as const)('the reads of %s', (_name, address, Gate, loading) => {
  const read = (stamp: string, readAt: string) => (
    <Gate stamp={stamp} readAt={at(readAt)}>
      <Typed whose={stamp} />
    </Gate>
  );
  /** The newest read has the stamp "bea". The page now in place has "rina" and an older time. */
  async function afterBea() {
    go('/services');
    const view = render(shell(<AccessGate key="other" stamp="bea" readAt={at('2')}>Other page</AccessGate>));
    go(address);
    view.rerender(shell(read('rina', '1')));
    await act(async () => undefined);
    expect(screen.queryByText('Page of rina')).not.toBeInTheDocument();
    expect(screen.getByText(loading)).toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    const show = async (page: ReactNode, loadedBy?: string) => {
      view.rerender(shell(page, loadedBy));
      await act(async () => undefined);
    };
    return { show };
  }

  it('shows a newer read with the earlier stamp, without a loop', async () => {
    const { show } = await afterBea();
    await show(read('rina', '3'));
    expect(screen.getByText('Page of rina')).toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('does not ask twice while the answer is on its way', async () => {
    const { show } = await afterBea();
    await show(read('rina', '1'));
    expect(screen.getByText(loading)).toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('takes no older read at another query for the answer', async () => {
    const { show } = await afterBea();
    go(`${address}?service=2`);
    await show(read('rina', '0'));
    expect(screen.queryByText('Page of rina')).not.toBeInTheDocument();
    expect(screen.getByText(loading)).toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });

  async function typed(next: ReactNode, loadedBy: string) {
    go(address);
    const view = render(shell(read('rina', '1')));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Typed by Rina' } });
    view.rerender(shell(next, loadedBy, '2'));
    await act(async () => undefined);
    return screen.getByRole<HTMLInputElement>('textbox').value;
  }

  it('starts the page afresh when a refresh finds another person by a stamp that does not say whose it is', async () => {
    expect(await typed(read('bea', '2'), 'bea')).toBe('');
    expect(screen.getByText('Page of bea')).toBeInTheDocument();
  });

  it('shows no page any more when a refresh finds another person', async () => {
    go(address);
    const view = render(shell(read('rina.all', '1'), 'rina.all'));
    expect(screen.getByText('Page of rina.all')).toBeInTheDocument();
    view.rerender(shell(read('bea.all', '2'), 'bea.all', '2'));
    await act(async () => undefined);
    expect(screen.queryByText(/Page of/)).not.toBeInTheDocument();
    expect(screen.getByText(loading)).toBeInTheDocument();
  });

  it('keeps the page as it is when a refresh finds the same person', async () => {
    expect(await typed(read('rina', '2'), 'rina')).toBe('Typed by Rina');
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});

it.each([
  ['a list', '/roster', AccessGate],
  ['a runsheet', '/runsheet', RunsheetArrived],
] as const)('keeps %s, with what is typed in it, through one read with a failed lookup and the refresh after it', async (_name, address, Gate) => {
  go(address);
  const page = (stamp: string, readAt: string) => (
    <Gate stamp={stamp} readAt={at(readAt)}>
      <Typed whose="rina" />
    </Gate>
  );
  // A page read with the failed lookup, in a layout read before it.
  const view = render(shell(page('rina without roster', '1')));
  await act(async () => undefined);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Typed by Rina' } });
  for (const [stamp, read] of [['rina', '2'], ['rina without roster', '3'], ['rina', '4']]) {
    view.rerender(shell(page(stamp, read), stamp, read));
    await act(async () => undefined);
    expect(screen.getByRole('textbox')).toHaveValue('Typed by Rina');
  }
  expect(mockRefresh).not.toHaveBeenCalled();
});

it('refuses a list with the earlier stamp once a newer read had narrower access', async () => {
  go('/services');
  const page = (stamp: string, readAt: string) => (
    <AccessGate key={readAt} stamp={stamp} readAt={at(readAt)}>
      <Typed whose={stamp} />
    </AccessGate>
  );
  const view = render(shell(page('rina', '1')));
  view.rerender(shell(page('rina narrowed', '2')));
  view.rerender(shell(page('rina', '1')));
  await act(async () => undefined);
  expect(screen.queryByText('Page of rina')).not.toBeInTheDocument();
  expect(screen.getByText('Loading services')).toBeInTheDocument();
});

it('keeps an open runsheet, with what is typed in it, when only the access of the same person changed', async () => {
  go('/runsheet');
  const page = (stamp: string) => (
    <RunsheetArrived stamp={stamp} readAt={at(stamp === 'rina' ? '1' : '2')}>
      <Typed whose="rina" />
    </RunsheetArrived>
  );
  const view = render(shell(page('rina')));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Typed by Rina' } });
  view.rerender(shell(page('rina narrowed'), 'rina narrowed', '2'));
  await act(async () => undefined);
  expect(screen.getByRole('textbox')).toHaveValue('Typed by Rina');
});
