/**
 * @jest-environment jsdom
 */
import { TextDecoder, TextEncoder } from 'util';
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder as any;

if (typeof (global as any).Request === 'undefined') {
  (global as any).Request = class Request {};
}
if (typeof (global as any).Response === 'undefined') {
  (global as any).Response = class Response {};
}

jest.mock('@auth0/nextjs-auth0', () => ({ getSession: jest.fn().mockResolvedValue(null) }));
jest.mock('@/server-actions/internal/rockFetch');
jest.mock('@/auth0-hooks/server/assertAuthenticated');
jest.mock('@/auth0-hooks/server/getServerSession');
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn().mockResolvedValue({}) }));
jest.mock('@/server-actions/rockGetRosterAssignments');
jest.mock('@/server-actions/rockGetRunsheetDetailsBatch');
jest.mock('@/server-actions/rockBulkSaveRunsheetItems');
jest.mock('@/server-actions/rockSaveRunsheetItemsFromTable');

/** Runsheet 255: the Classic fixture screens draw their made-up rows and call no server action. */
import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { STORAGE_KEY_VIEW_MODE } from '@/lib/userPreferences';
import { rockGetRosterAssignments } from '@/server-actions/rockGetRosterAssignments';
import { rockGetRunsheetDetailsBatch } from '@/server-actions/rockGetRunsheetDetailsBatch';

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, 'grid');
});

const headings = () =>
  Array.from(document.querySelectorAll('tbody tr[data-section]')).map(
    (tr) => tr.querySelector('[data-testid="section-set-time"]')!.textContent,
  );

describe('runsheet 255: Classic fixture screens', () => {
  it.each(['SectionsClassic', 'OverClassic'])('%s draws the headings without asking Rock for a roster', async (name) => {
    const { default: Screen } = await import(`../screens/${name}`);
    render(<Screen />);
    expect(headings()).toEqual(['', 'Ends 9:15 AM', '', '20 min', '']);
    expect(rockGetRosterAssignments).not.toHaveBeenCalled();
  });

  it('OverClassic has songs that run past Fast Songs\' end while what follows keeps its time', async () => {
    const { default: Screen } = await import('../screens/OverClassic');
    render(<Screen />);
    const start = (title: string) =>
      Array.from(document.querySelectorAll<HTMLTableRowElement>('tbody tr')).find((tr) => tr.textContent!.includes(title))!.cells[1]
        .textContent;
    // The Joy starts 9:08 for 10 minutes, past 9:15, and MC1 still starts at 9:15.
    expect([start('The Joy'), start('MC1')]).toEqual(['9:08:00 AM', '9:15:00 AM']);
  });

  it('PlainClassic draws no heading', async () => {
    const { default: Screen } = await import('../screens/PlainClassic');
    render(<Screen />);
    expect(document.querySelectorAll('tbody tr').length).toBeGreaterThan(5);
    expect(document.querySelector('[data-section]')).toBeNull();
  });

  it('SectionsCompare shows one set time that differs, from made-up services', async () => {
    const { default: Screen } = await import('../screens/SectionsCompare');
    render(<Screen />);
    await waitFor(() => expect(screen.getAllByText('9AM')).not.toHaveLength(0));
    const bands = Array.from(document.querySelectorAll<HTMLElement>('[data-section]'));
    const setTimes = bands.flatMap((band) =>
      Array.from(band.querySelectorAll('tbody tr'))
        .filter((tr) => tr.firstElementChild!.textContent === 'Set time')
        .map((tr) => Array.from(tr.children).slice(1).map((cell) => cell.textContent)),
    );
    expect(setTimes).toEqual([
      ['Ends 9:15 AM', 'Ends 9:15 AM'],
      ['20 min', '25 min'],
    ]);
    expect(rockGetRunsheetDetailsBatch).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Save Comparison Edits/ })).toBeNull();
  });
});
