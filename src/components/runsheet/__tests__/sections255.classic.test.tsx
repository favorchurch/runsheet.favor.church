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
jest.mock('@/server-actions/rockBulkSaveRunsheetItems');
jest.mock('@/server-actions/rockSaveRunsheetItemsFromTable');
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels');
jest.mock('@/server-actions/rockGetRunsheetDetailsBatch');
jest.mock('@/server-actions/rockDuplicateServiceRunsheet');
jest.mock('@/server-actions/rockDeleteServiceRunsheet');
jest.mock('@/server-actions/getRockContentChannelOptions');
jest.mock('@/server-actions/rockGetScheduleOptions');
jest.mock('@/components/runsheet/runsheetQueries', () => ({
  ...jest.requireActual('@/components/runsheet/runsheetQueries'),
  useRosterAssignments: () => ({ data: undefined }),
}));

/** Runsheet 255: section headings in the Classic editor, its table and its phone cards. */
import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { RunsheetTableEditor } from '@/components/runsheet/RunsheetTableEditor';
import { STORAGE_KEY_VIEW_MODE } from '@/lib/userPreferences';
import { rockSaveRunsheetItemsFromTable } from '@/server-actions/rockSaveRunsheetItemsFromTable';
import type { DynamicAttributeColumn, RunsheetItemRow } from '@/types/Runsheet';

const columns: DynamicAttributeColumn[] = [{ id: 101, key: 'DESCRIPTION', name: 'Detail' }];
const save = jest.mocked(rockSaveRunsheetItemsFromTable);

const row = (id: number, title: string, duration: number, section = ''): RunsheetItemRow => ({
  id,
  title,
  order: id,
  duration,
  attributeValues: { ACTIVITYTITLE: title, DESCRIPTION: '', ...(section ? { SECTION: section } : {}) },
});

/**
 * From 8:00. The first heading stores minutes that no reader may count, and that the HH:MM:SS card
 * field cannot hold, so writing the field back would show.
 */
const items = () => [
  row(1, 'Countdown', 10),
  row(2, 'Bumper', 0),
  row(3, 'Songs', 7.001, 'end:30'),
  row(4, 'Prayer', 0),
  row(5, 'Joy', 5),
  row(6, 'Welcome', 0, 'none'),
  row(7, 'MC', 5),
];

/** From 8:00: Songs ends 8:10, its songs run to 8:16. */
const overrun = () => [
  row(1, 'Songs', 0, 'end:10'),
  row(2, 'First', 8),
  row(3, 'Second', 8),
  row(4, 'Welcome', 0, 'none'),
  row(5, 'MC', 5),
];

function renderEditor(rows = items(), { date = 'November 22, 2026', mode = 'grid' } = {}) {
  window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, mode);
  return render(
    <RunsheetTableEditor
      channelId={9}
      channelName={`MNL Crowne // ${date} // 9AM`}
      columns={columns}
      initialItems={rows}
      initialStartTime="8:00:00 AM"
    />,
  );
}

const rowsIn = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'));
const rowNamed = (container: HTMLElement, title: string) => rowsIn(container).find((tr) => tr.textContent?.includes(title))!;
const cardNamed = (container: HTMLElement, title: string) =>
  Array.from(container.querySelectorAll<HTMLElement>('[id^="card_item_"]')).find((card) => card.querySelector('h4')?.textContent === title)!;
/** The Start and Duration cells a row draws itself (a merged block draws them on its first row). */
const timeCells = (tr: HTMLTableRowElement) => [tr.cells[1], tr.cells[2]].map((cell) => cell.textContent);

beforeEach(() => {
  window.localStorage.clear();
  jest.clearAllMocks();
  save.mockResolvedValue({ success: true, results: [] } as any);
});

describe('runsheet 255: the Classic table with sections', () => {
  it('shows a heading with its set time, no start or duration, and keeps it out of the rows around it', () => {
    const { container } = renderEditor();
    const songs = rowNamed(container, 'Songs');
    expect(songs).toHaveAttribute('data-section');
    expect(timeCells(songs)).toEqual(['', 'Ends 8:30 AM']);
    expect(songs.cells[1].rowSpan).toBe(1);
    expect(timeCells(rowNamed(container, 'Welcome'))).toEqual(['', '']);

    // The row above merges its own sub-item and stops at the heading.
    expect(rowNamed(container, 'Countdown').cells[1].rowSpan).toBe(2);
    // A 0-minute row under a heading has its own cells, at the section's start.
    expect(timeCells(rowNamed(container, 'Prayer'))).toEqual(['8:10:00 AM', '-']);
    expect(timeCells(rowNamed(container, 'Joy'))).toEqual(['8:10:00 AM', '00:05:00']);
    // The section ends when it says, however short its songs run.
    expect(timeCells(rowNamed(container, 'MC'))).toEqual(['8:30:00 AM', '00:05:00']);
    expect(rowNamed(container, 'Joy')).not.toHaveAttribute('data-section');
  });

  it('ends at the walk\'s end and counts activity time once', () => {
    const { container } = renderEditor();
    const foot = container.querySelector('tfoot')!;
    expect(foot.textContent).toContain('Service End: 8:35:00 AM');
    expect(foot.textContent).toContain('Activity time: 00:20:00');
    expect(foot.textContent).not.toContain('Total Duration');
  });

  const markButton = (tr: HTMLElement) => within(tr).queryByTitle('Mark cell as Music / Song');

  it('offers Mark Music on an activity and not on a heading', () => {
    const { container } = renderEditor();
    expect(markButton(rowNamed(container, 'Joy'))).not.toBeNull();
    for (const title of ['Songs', 'Welcome']) {
      expect(within(rowNamed(container, title)).queryByTitle(/Music/)).toBeNull();
    }
  });

  it('lets a heading already marked as music be unmarked, and then offers it no more', () => {
    const marked = items().map((item) => (item.id === 3 ? { ...item, songItemId: 0 } : item));
    const { container } = renderEditor(marked);
    fireEvent.mouseDown(within(rowNamed(container, 'Songs')).getByTitle('Music Cell (Click to toggle off)'));
    expect(within(rowNamed(container, 'Songs')).queryByTitle(/Music/)).toBeNull();
  });

  const scheduleRow = () => screen.getByText('Runsheet Schedule').parentElement!.textContent;

  it('counts activities only, not headings', () => {
    renderEditor();
    expect(scheduleRow()).toBe('Runsheet Schedule(5 segments)');
  });

  it('counts every row of a runsheet with no headings', () => {
    renderEditor([row(1, 'Countdown', 10), row(2, 'Bumper', 0), row(3, 'MC', 5)]);
    expect(scheduleRow()).toBe('Runsheet Schedule(3 segments)');
  });

  it('opens no duration input on a heading', () => {
    const { container } = renderEditor();
    fireEvent.click(rowNamed(container, 'Songs').cells[2]);
    expect(container.querySelector('tbody input[placeholder="00:00:00"]')).toBeNull();
    fireEvent.click(rowNamed(container, 'Joy').cells[2]);
    expect(container.querySelector('tbody input[placeholder="00:00:00"]')).not.toBeNull();
  });

  it('moves the live row by the walk when a section runs over', () => {
    jest.useFakeTimers();
    // 8:12 AM Manila.
    jest.setSystemTime(new Date(Date.UTC(2026, 10, 22, 0, 12)));
    try {
      const { container } = renderEditor(overrun());
      expect(['Songs', 'First', 'Second', 'MC'].map((title) => rowNamed(container, title).dataset.progress)).toEqual([
        'past',
        'past',
        'past',
        'current',
      ]);
      expect(rowNamed(container, 'Welcome').dataset.progress).toBe('upcoming');
    } finally {
      jest.useRealTimers();
    }
  });

  it('never marks a heading as now, and greys it only once its rows are over', () => {
    jest.useFakeTimers();
    // 8:05 AM Manila: the first song of the section is on.
    jest.setSystemTime(new Date(Date.UTC(2026, 10, 22, 0, 5)));
    try {
      const { container } = renderEditor(overrun());
      expect(rowNamed(container, 'First').dataset.progress).toBe('current');
      expect(rowNamed(container, 'Songs').dataset.progress).toBe('upcoming');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('runsheet 255: a past heading in the Classic table', () => {
  it('takes the past fill of the activities and drops its own, keeping its rule line', () => {
    jest.useFakeTimers();
    // 8:12 AM Manila: Songs and its rows are over, MC is on, so Welcome is not over.
    jest.setSystemTime(new Date(Date.UTC(2026, 10, 22, 0, 12)));
    try {
      const { container } = renderEditor(overrun());
      const [songs, first, welcome] = ['Songs', 'First', 'Welcome'].map((title) => rowNamed(container, title));
      expect([songs.dataset.progress, first.dataset.progress]).toEqual(['past', 'past']);
      expect(first).toHaveClass('[&>td]:!bg-slate-200');
      expect(songs).toHaveClass('[&>td]:!bg-slate-200', '!border-t-2');
      expect(songs).not.toHaveClass('[&>td]:bg-slate-100');
      expect(welcome).toHaveClass('[&>td]:bg-slate-100', '!border-t-2');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('runsheet 255: the Classic phone cards with sections', () => {
  it('shows a heading card with its set time and no start, and the walk\'s end and total', () => {
    const { container } = renderEditor(items(), { mode: 'cards' });
    const songs = cardNamed(container, 'Songs');
    expect(songs).toHaveAttribute('data-section');
    expect(within(songs).getByTestId('section-set-time').textContent).toBe('Ends 8:30 AM');
    expect(songs.textContent).not.toMatch(/\d:\d\d:\d\d/);
    expect(cardNamed(container, 'MC').textContent).toContain('8:30:00 AM');
    const summary = screen.getByText('Estimated Service End').parentElement!;
    expect(summary.textContent).toContain('8:35:00 AM(Activity time: 00:20:00)');
  });

  it('gives a heading title the larger size only, with no smaller one to override it', () => {
    const { container } = renderEditor(items(), { mode: 'cards' });
    const title = (name: string) => cardNamed(container, name).querySelector('h4')!;
    expect(title('Songs')).toHaveClass('text-base');
    // One at a time: `not.toHaveClass` of both would pass with either one of them there.
    expect(title('Songs')).not.toHaveClass('text-xs');
    expect(title('Songs')).not.toHaveClass('sm:text-sm');
    expect(title('Joy')).toHaveClass('text-xs', 'sm:text-sm');
  });

  it('offers Mark Music in an activity\'s card editor and not in a heading\'s', () => {
    const { container } = renderEditor(items(), { mode: 'cards' });
    fireEvent.click(cardNamed(container, 'Songs'));
    expect(screen.getByText('Section heading · Ends 8:30 AM')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mark Music|Music Segment/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
    fireEvent.click(cardNamed(container, 'Joy'));
    expect(screen.getByRole('button', { name: 'Mark Music' })).toBeInTheDocument();
  });

  it('lets a heading already marked as music be unmarked in its card editor', () => {
    const marked = items().map((item) => (item.id === 3 ? { ...item, songItemId: 0 } : item));
    const { container } = renderEditor(marked, { mode: 'cards' });
    fireEvent.click(cardNamed(container, 'Songs'));
    fireEvent.click(screen.getByRole('button', { name: 'Music Segment' }));
    expect(screen.queryByRole('button', { name: /Mark Music|Music Segment/ })).toBeNull();
  });

  it('lets the header row of the card marked as now wrap on a phone, and no other card', () => {
    jest.useFakeTimers();
    // 8:05 AM Manila: the first song of the section is on.
    jest.setSystemTime(new Date(Date.UTC(2026, 10, 22, 0, 5)));
    try {
      const { container } = renderEditor(overrun(), { mode: 'cards' });
      expect(cardNamed(container, 'First').dataset.progress).toBe('current');
      const header = (title: string) => cardNamed(container, title).firstElementChild as HTMLElement;
      expect(header('First')).toHaveClass('flex-wrap', 'sm:flex-nowrap');
      // Wrapped, the buttons stay on the right, and Edit Card is as tall to tap as the move buttons.
      expect(header('First').lastElementChild).toHaveClass('ml-auto', 'sm:ml-0');
      const editCard = (title: string) => within(cardNamed(container, title)).getByRole('button', { name: 'Edit Card' });
      expect(editCard('First')).toHaveClass('min-h-11', 'sm:min-h-0');
      // Every other card keeps the classes it had.
      for (const title of ['Songs', 'Second', 'Welcome', 'MC']) {
        expect(header(title).className).toBe('flex items-center justify-between');
        expect(header(title).lastElementChild!.className).toBe('flex items-center gap-1.5');
        expect(editCard(title).className).toBe(
          'rounded bg-pink-700 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-pink-800 cursor-pointer shadow-xs',
        );
      }
    } finally {
      jest.useRealTimers();
    }
  });

  it('gives a heading no duration field to type in', () => {
    const { container } = renderEditor(items(), { mode: 'cards' });
    fireEvent.click(cardNamed(container, 'Songs'));
    expect(screen.getByText('Section heading · Ends 8:30 AM')).toBeInTheDocument();
    expect(screen.queryByText('Segment Duration (HH:MM:SS)')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
    fireEvent.click(cardNamed(container, 'Joy'));
    expect(screen.getByText('Segment Duration (HH:MM:SS)')).toBeInTheDocument();
  });
});

describe('runsheet 255: a Classic save keeps every section', () => {
  /** The rows of the last save, by title. */
  const sent = () => new Map(save.mock.calls.at(-1)![1].map((item: RunsheetItemRow) => [item.title, item]));
  const headings = () => [...sent().values()].filter((item) => item.attributeValues?.SECTION);

  /** A heading the save sends carries its stored type, time and duration, and never asks to write them. */
  const expectHeadingsKept = () => {
    for (const heading of headings()) {
      const stored = items().find((item) => item.id === heading.id)!;
      expect(heading.attributeValues!.SECTION).toBe(stored.attributeValues!.SECTION);
      expect(heading.duration).toBe(stored.duration);
      expect(heading.changedKeys).not.toContain('SECTION');
      expect(heading.changedKeys).not.toContain('duration');
    }
  };

  async function saveCard(card: HTMLElement, edit: () => void) {
    jest.useFakeTimers();
    try {
      fireEvent.click(card);
      edit();
      fireEvent.click(screen.getAllByRole('button', { name: 'Save Card' })[0]);
      await act(async () => {
        await jest.runOnlyPendingTimersAsync();
      });
    } finally {
      jest.useRealTimers();
    }
  }

  it('after a title and a note on the heading itself', async () => {
    const { container } = renderEditor(items(), { mode: 'cards' });
    await saveCard(cardNamed(container, 'Songs'), () => {
      fireEvent.change(screen.getByPlaceholderText('Enter activity title...'), { target: { value: 'Fast Songs' } });
      fireEvent.change(screen.getByPlaceholderText('Enter detail...'), { target: { value: 'Full band' } });
    });
    const heading = sent().get('Fast Songs')!;
    expect(heading.changedKeys).toEqual(expect.arrayContaining(['title', 'DESCRIPTION']));
    expect(heading.attributeValues!.SECTION).toBe('end:30');
    expect(heading.duration).toBe(7.001);
    expect(heading.changedKeys).not.toContain('SECTION');
    expect(heading.changedKeys).not.toContain('duration');
  });

  it('after a duration, an added row and a new order', async () => {
    const { container } = renderEditor(items(), { mode: 'cards' });
    // Up past Prayer, then up past the Songs heading, which the save then has to send.
    fireEvent.click(within(cardNamed(container, 'Joy')).getByTitle('Move up'));
    fireEvent.click(within(cardNamed(container, 'Joy')).getByTitle('Move up'));
    fireEvent.click(screen.getAllByRole('button', { name: /Add Row/i })[0]);
    await saveCard(cardNamed(container, 'Joy'), () => {
      const duration = screen.getByPlaceholderText('00:05:00');
      fireEvent.change(duration, { target: { value: '00:06:00' } });
      fireEvent.blur(duration);
    });
    expect(sent().get('Joy')!.duration).toBe(6);
    expect(sent().get('New Segment')!.attributeValues).not.toHaveProperty('SECTION');
    expect(sent().get('Prayer')!.changedKeys).toContain('order');
    expect(headings().map((item) => item.title)).toContain('Songs');
    expectHeadingsKept();
  });

  it('after a heading itself is moved', async () => {
    const { container } = renderEditor(items(), { mode: 'cards' });
    fireEvent.click(within(cardNamed(container, 'Songs')).getByTitle('Move up'));
    await saveCard(cardNamed(container, 'MC'), () => {});
    expect(headings().map((item) => item.title)).toContain('Songs');
    expectHeadingsKept();
  });
});
