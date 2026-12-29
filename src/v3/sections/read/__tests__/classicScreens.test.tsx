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
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels');
jest.mock('@/server-actions/rockGetRunsheetDetailsBatch');
jest.mock('@/server-actions/rockBulkSaveRunsheetItems');
jest.mock('@/server-actions/rockSaveRunsheetItemsFromTable');

/** Runsheet 255: the Classic fixture screens draw their made-up rows and call no server action. */
import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { STORAGE_KEY_VIEW_MODE } from '@/lib/userPreferences';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetRosterAssignments } from '@/server-actions/rockGetRosterAssignments';
import { rockGetRunsheetDetailsBatch } from '@/server-actions/rockGetRunsheetDetailsBatch';

beforeEach(() => {
  jest.clearAllMocks();
  // The mark Next's router leaves on the history entry, which the screens that click wait for.
  window.history.replaceState({ __NA: true }, '');
  jest.mocked(rockGetAvailableRunsheetChannels).mockResolvedValue({ success: true, channels: [] });
  window.localStorage.clear();
  window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, 'grid');
});

/** A screen that clicks for itself does so on a 100 ms timer, after its first render of the whole editor. */
const SLOW = { timeout: 10_000 };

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

  it('SectionsCompareKeys keeps the heading "Songs" and the activity "section::Songs" apart', async () => {
    const { default: Screen } = await import('../screens/SectionsCompareKeys');
    render(<Screen />);
    await waitFor(() => expect(screen.getByText('section::Songs')).toBeInTheDocument());
    expect(screen.getByText('Songs')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-section]')).toHaveLength(1);
    expect(rockGetRunsheetDetailsBatch).not.toHaveBeenCalled();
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

  it('SectionsCompareFull lets the frame grow with its list, on this screen only', async () => {
    const { default: Screen } = await import('../screens/SectionsCompareFull');
    const view = render(<Screen />);
    await waitFor(() => expect(screen.getAllByText('9AM')).not.toHaveLength(0));
    const list = document.querySelector('[data-testid="classic-fixture"] .flex-1.overflow-auto')!;
    expect(list.querySelectorAll('[data-section]')).toHaveLength(5);
    const style = (element: Element) => getComputedStyle(element);
    expect([style(list).overflow, style(list).flex]).toEqual(['visible', '0 0 auto']);
    const overlay = document.querySelector('[data-testid="classic-fixture"] .fixed.inset-0')!;
    expect(style(overlay).position).toBe('static');
    expect([style(overlay.firstElementChild!).height, style(overlay.firstElementChild!).overflow]).toEqual(['auto', 'visible']);
    expect(rockGetRunsheetDetailsBatch).not.toHaveBeenCalled();
    view.unmount();
    expect(document.head.innerHTML + document.body.innerHTML).not.toContain('overflow: visible');
  });

  it('SectionsDiff opens the diff by itself, with one set time changed, and calls no server action', async () => {
    const { default: Screen } = await import('../screens/SectionsDiff');
    render(<Screen />);
    const diff = await screen.findByTestId('inline-service-diff-container', {}, SLOW);
    const changed = Array.from(diff.querySelectorAll<HTMLTableRowElement>('tbody tr[data-section]')).map((tr) => [
      tr.cells[2].textContent,
      tr.cells[1].textContent,
    ]);
    expect(changed).toEqual([
      ['Pre-service', ''],
      ['Fast Songs', 'Ends 9:15 AM'],
      ['Welcome', ''],
      ['Slow Songs', '(20 min)25 min'],
      ['Message', ''],
    ]);
    for (const song of ['Angels Medley', 'The Joy', 'Steadfast', 'Even Here']) {
      expect(within(diff).getByText(song)).toBeInTheDocument();
    }
    expect(rockGetAvailableRunsheetChannels).not.toHaveBeenCalled();
    expect(rockGetRunsheetDetailsBatch).not.toHaveBeenCalled();
  });

  it.each(['grid', 'cards'])('LiveClassic marks the song as now and no heading, and puts the clock back (%s)', async (view) => {
    window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, view);
    const realDate = globalThis.Date;
    const { default: Screen } = await import('../screens/LiveClassic');
    const rendered = render(<Screen />);
    const current = () => Array.from(document.querySelectorAll('[data-progress="current"]'));
    // The table row, and in the card view its card too.
    await waitFor(() => expect(current()).toHaveLength(view === 'cards' ? 2 : 1));
    for (const marked of current()) {
      expect(marked.textContent).toContain('Angels Medley');
      expect(marked.hasAttribute('data-section')).toBe(false);
    }
    expect(document.querySelectorAll('[data-section][data-progress="upcoming"]').length).toBeGreaterThan(0);
    rendered.unmount();
    expect(globalThis.Date).toBe(realDate);
  });

  it('HeadingEdit clicks the duration cell of the table, which opens no input', async () => {
    const clicks: Element[] = [];
    const record = (event: Event) => clicks.push(event.target as Element);
    document.addEventListener('click', record, true);
    const { default: Screen } = await import('../screens/HeadingEdit');
    render(<Screen />);
    expect(await screen.findByTestId('fixture-note', {}, SLOW)).toHaveTextContent('Inputs opened in the table: 0.');
    document.removeEventListener('click', record, true);
    const outlined = Array.from(document.querySelectorAll<HTMLElement>('tbody td')).filter((td) => td.style.outline);
    expect(outlined.map((td) => [td.dataset.testid, td.textContent])).toEqual([['section-set-time', 'Ends 9:15 AM']]);
    expect(clicks).toEqual(outlined);
    expect(document.querySelector('tbody input, tbody textarea')).toBeNull();
    expect(screen.queryByText(/Edit Card #/)).toBeNull();
    // The same click on a song's duration does open one, so none here means the heading refused it.
    fireEvent.click(document.querySelector('tbody td[title="Click to edit duration"]')!);
    expect(document.querySelector('tbody input')).not.toBeNull();
  });

  it('HeadingEdit clicks once when its timer runs again before the click is drawn', async () => {
    const { default: Screen } = await import('../screens/HeadingEdit');
    const clicks = jest.fn();
    document.addEventListener('click', clicks, true);
    jest.useFakeTimers();
    try {
      render(<Screen />);
      // Inside one act nothing is drawn until it ends, so every run sees the screen as it was.
      act(() => void jest.advanceTimersByTime(350));
      expect(clicks).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('fixture-note')).toBeNull();
      act(() => void jest.advanceTimersByTime(100));
      expect(clicks).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('fixture-note')).toHaveTextContent('Inputs opened in the table: 0.');
    } finally {
      jest.useRealTimers();
      document.removeEventListener('click', clicks, true);
    }
  });

  it('HeadingEdit opens the card editor of Fast Songs on a phone', async () => {
    window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, 'cards');
    const { default: Screen } = await import('../screens/HeadingEdit');
    render(<Screen />);
    expect(await screen.findByText('Section heading · Ends 9:15 AM', {}, SLOW)).toBeInTheDocument();
    expect(screen.queryByText('Segment Duration (HH:MM:SS)')).toBeNull();
    expect(screen.queryByTestId('fixture-note')).toBeNull();
  });

  it('a screen that clicks waits for the router before it does', async () => {
    window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, 'cards');
    window.history.replaceState(null, '');
    const { default: Screen } = await import('../screens/HeadingEdit');
    render(<Screen />);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.queryByText(/Edit Card #/)).toBeNull();
    window.history.replaceState({ __NA: true }, '');
    expect(await screen.findByText(/Edit Card #/, {}, SLOW)).toBeInTheDocument();
  });
});
