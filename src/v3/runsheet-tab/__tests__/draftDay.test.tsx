/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { SaveCancelProvider } from '@/v3/draft/switch';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { fixturePlan } from '@/v3/workspace/fixtures/data';

/* Runsheet 542: the tab stays on its day while a draft is open, and both runsheet pages outlast a Save. */

const mockReplace = jest.fn();
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh, replace: mockReplace, push: jest.fn() }), usePathname: () => '/runsheet' }));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({
  saveDraft: jest.fn(async (input: { newRows: Array<{ clientId: string }> }) => ({
    status: 'saved',
    items: input.newRows.map((row) => ({ target: { kind: 'row', clientId: row.clientId }, state: 'stored' })),
    conflicts: [],
    newIds: Object.fromEntries(input.newRows.map((row, index) => [row.clientId, 500 + index])),
    changes: [],
    history: { recorded: true },
  })),
}));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));

beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState(null, '', '/runsheet');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  // 11:59 PM in Manila.
  jest.useFakeTimers({ now: new Date('2026-12-13T15:59:00Z') });
});
afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const tab = () =>
  render(
    <SaveCancelProvider value>
      <ConnectedWorkspace
        entry="tab"
        plan={fixturePlan({ canEdit: true })}
        title="Sunday Service"
        sub="Manila"
        songs={{}}
        schedule={{ dateKey: '2026-12-13', timeZone: 'Asia/Manila', campusName: 'Manila' }}
        clock={{ dateKey: '2026-12-13', minutes: 23 * 60 + 59 }}
      />
    </SaveCancelProvider>,
  );

const toNextDay = () => act(() => jest.advanceTimersByTimeAsync(2 * 60_000));
const newDay = () => mockReplace.mock.calls.filter(([href]) => href === '/runsheet');

it('moves to the next day at midnight with no draft', async () => {
  tab();
  await toNextDay();
  expect(newDay()).toHaveLength(1);
});

it.each(['Cancel', 'Save', 'Discard'])('waits while a draft is open, and moves after %s', async (answer) => {
  tab();
  fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
  const editor = document.querySelector<HTMLElement>('.v3-ed')!;
  await toNextDay();
  expect(newDay()).toHaveLength(0);
  if (answer !== 'Discard') {
    fireEvent.click(within(editor).getByRole('button', { name: answer }));
  } else {
    fireEvent.click(within(editor).getByRole('button', { name: 'Close editor' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Save changes to New activity?' })).getByRole('button', { name: 'Discard' }));
  }
  await act(() => jest.advanceTimersByTimeAsync(2_000));
  expect(newDay()).toHaveLength(1);
  // A reload here would have moved the tab while the draft was still open.
  expect(mockRefresh).not.toHaveBeenCalled();
});

it('reloads after a Save before midnight', async () => {
  tab();
  fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
  fireEvent.click(within(document.querySelector<HTMLElement>('.v3-ed')!).getByRole('button', { name: 'Save' }));
  await act(() => jest.advanceTimersByTimeAsync(2_000));
  expect(mockRefresh).toHaveBeenCalled();
});

it('gives both runsheet pages longer than a Save takes', () => {
  const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
  const budget = Number(/SAVE_TIME_BUDGET_MS = ([\d_]+)/.exec(read('src/server-actions/v3/plan/draftOps.ts'))![1].replace(/_/g, ''));
  expect(budget).toBeGreaterThan(0);
  for (const page of ['src/app/(v3)/runsheet/page.tsx', 'src/app/(v3)/services/[channelId]/page.tsx']) {
    const seconds = Number(/^export const maxDuration = (\d+);$/m.exec(read(page))![1]);
    expect(seconds).toBe(60);
    expect(seconds * 1000).toBeGreaterThan(budget);
  }
});
