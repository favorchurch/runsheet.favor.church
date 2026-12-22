/**
 * @jest-environment jsdom
 */
import { TextEncoder, TextDecoder } from 'util';
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder as any;

if (typeof (global as any).Request === 'undefined') {
  (global as any).Request = class Request {};
}
if (typeof (global as any).Response === 'undefined') {
  (global as any).Response = class Response {};
}

jest.mock('@auth0/nextjs-auth0', () => ({
  getSession: jest.fn().mockResolvedValue(null),
}));
jest.mock('@/server-actions/internal/rockFetch');
jest.mock('@/auth0-hooks/server/assertAuthenticated');
jest.mock('@/auth0-hooks/server/getServerSession');
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn().mockResolvedValue({}) }));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels');
jest.mock('@/server-actions/rockGetRunsheetDetailsBatch');
jest.mock('@/server-actions/rockBulkSaveRunsheetItems');
jest.mock('@/server-actions/rockDuplicateServiceRunsheet');
jest.mock('@/server-actions/rockDeleteServiceRunsheet');
jest.mock('@/server-actions/getRockContentChannelOptions');
jest.mock('@/server-actions/rockGetScheduleOptions');
jest.mock('@/components/runsheet/runsheetQueries', () => ({
  ...jest.requireActual('@/components/runsheet/runsheetQueries'),
  useRosterAssignments: () => ({ data: undefined }),
}));
jest.mock('@/lib/richText', () => ({
  htmlToPlainText: (s: string) => s,
  legacyValueToHtml: (s: string) => s,
  sanitizeRichText: (s: string) => s,
  extractCellUrl: (s: string) => ({ contentHtml: s, url: null }),
  embedCellUrl: (contentHtml: string, url: string | null) => (url ? `${contentHtml}${url}` : contentHtml),
  isRichTextEmpty: (s: string) => !s,
  normalizeRichTextValue: (s: string) => s || '',
  RICH_TEXT_ALLOWED_TAGS: ['p', 'b', 'i', 'strong', 'em', 'span', 'br', 'ul', 'ol', 'li', 'a'],
  RICH_TEXT_ALLOWED_ATTR: ['href', 'target', 'style', 'class', 'rel', 'data-cell-url'],
}));

import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RunsheetTableEditor } from '@/components/runsheet/RunsheetTableEditor';
import { SINGLE_CAMPUS_SCHEDULE_HINT } from '@/components/runsheet/CreateRunsheetForm';
import { getRockContentChannelOptions } from '@/server-actions/getRockContentChannelOptions';
import { rockGetScheduleOptions } from '@/server-actions/rockGetScheduleOptions';
import { rockDuplicateServiceRunsheet } from '@/server-actions/rockDuplicateServiceRunsheet';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';

const categories = [
  { id: 10, name: 'MNL | SUNDAY SERVICES' },
  { id: 20, name: 'BNE | SUNDAY SERVICES' },
  { id: 590, name: 'MNL | ALL EVENTS' },
];

function renderEditor(props: Partial<React.ComponentProps<typeof RunsheetTableEditor>> = {}) {
  return render(
    <RunsheetTableEditor
      channelId={1}
      channelName="MNL Crowne // August 9, 2026 // 10AM"
      columns={[]}
      initialItems={[]}
      initialStartTime="10:00 AM"
      canEdit
      editorMode="edit"
      {...props}
    />,
  );
}

async function openDuplicate() {
  fireEvent.click(screen.getAllByRole('button', { name: /^duplicate$/i })[0]);
  await waitFor(() => expect(screen.getByRole('heading', { name: /duplicate runsheet/i })).toBeInTheDocument());
  await waitFor(() => expect(screen.queryByText(/loading options/i)).not.toBeInTheDocument());
}

function categoryNames() {
  const heading = screen.getByRole('heading', { name: /duplicate runsheet/i });
  const select = heading.parentElement!.querySelector('select')!;
  return Array.from(select.querySelectorAll('option')).map((o) => o.textContent);
}

describe('RunsheetTableEditor duplicate campus scope', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
    (getRockContentChannelOptions as jest.Mock).mockResolvedValue({
      success: true,
      types: [{ id: 13, name: 'Service Runsheet' }],
      categories,
    });
    (rockGetScheduleOptions as jest.Mock).mockResolvedValue({ success: true, schedules: [] });
    (rockBulkSaveRunsheetItems as jest.Mock).mockResolvedValue({ success: true, results: [] });
  });

  it('offers no campus categories and refuses a campus title when runsheetCampuses is undefined', async () => {
    renderEditor({ runsheetCampuses: undefined });
    await openDuplicate();

    expect(categoryNames()).toEqual(['No Categories Available']);

    const heading = screen.getByRole('heading', { name: /duplicate runsheet/i });
    const titleInput = heading.parentElement!.querySelector('input[type="text"]') as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: 'MNL Crowne // August 16, 2026 // 10AM' } });
    fireEvent.submit(titleInput.closest('form')!);

    expect(await screen.findByText(/not authorized to create runsheets for any campus/i)).toBeInTheDocument();
    expect(rockDuplicateServiceRunsheet).not.toHaveBeenCalled();
  });

  it('offers every category to a Global user', async () => {
    renderEditor({ runsheetCampuses: ['ALL'] });
    await openDuplicate();
    expect(categoryNames()).toEqual(categories.map((c) => c.name));
  });

  it('offers only the Grow category to a Grow-only editor', async () => {
    renderEditor({ runsheetCampuses: [], growOnly: true });
    await openDuplicate();
    expect(categoryNames()).toEqual(['MNL | ALL EVENTS']);
  });
});

describe('RunsheetTableEditor duplicate hint for a schedule list with no single campus', () => {
  const SCHEDULE = { id: 564, name: 'MNL Crowne 9AM', categoryId: 417, timeLabel: '9AM' };
  const EMPTY_FOR_CAMPUS = { success: true, schedules: [], emptyReason: 'needs-single-campus' };
  // The channel name in renderEditor's default is August 9, 2026.
  const CHANNEL_DATE = '2026-08-09';

  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
    (getRockContentChannelOptions as jest.Mock).mockResolvedValue({
      success: true,
      types: [{ id: 13, name: 'Service Runsheet' }],
      categories,
    });
    (rockBulkSaveRunsheetItems as jest.Mock).mockResolvedValue({ success: true, results: [] });
  });

  function dialog() {
    return screen.getByRole('heading', { name: /duplicate runsheet/i }).parentElement!;
  }
  function categorySelect() {
    return dialog().querySelectorAll('select')[0] as HTMLSelectElement;
  }
  function scheduleSelect() {
    return dialog().querySelectorAll('select')[1] as HTMLSelectElement;
  }
  function dateInput() {
    return dialog().querySelector('input[type="date"]') as HTMLInputElement;
  }

  async function openWithSchedulesLoaded() {
    renderEditor({ runsheetCampuses: ['ALL'] });
    await openDuplicate();
    await waitFor(() => expect(rockGetScheduleOptions).toHaveBeenCalled());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('shows the hint directly under the target schedule select, linked with aria-describedby', async () => {
    (rockGetScheduleOptions as jest.Mock).mockResolvedValue(EMPTY_FOR_CAMPUS);
    await openWithSchedulesLoaded();

    const hint = await screen.findByText(SINGLE_CAMPUS_SCHEDULE_HINT);
    expect(scheduleSelect().nextElementSibling).toBe(hint);
    expect(scheduleSelect().getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('clears the hint when the category changes to one that returns schedules', async () => {
    (rockGetScheduleOptions as jest.Mock).mockImplementation(async (categoryId: number) =>
      categoryId === 10 ? EMPTY_FOR_CAMPUS : { success: true, schedules: [SCHEDULE] },
    );
    await openWithSchedulesLoaded();
    await screen.findByText(SINGLE_CAMPUS_SCHEDULE_HINT);

    fireEvent.change(categorySelect(), { target: { value: '20' } });

    await waitFor(() => expect(scheduleSelect().textContent).toContain('MNL Crowne 9AM'));
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();
    expect(scheduleSelect()).not.toHaveAttribute('aria-describedby');
  });

  it('clears the hint when the date changes to one that returns schedules', async () => {
    (rockGetScheduleOptions as jest.Mock).mockImplementation(async (_categoryId: number, date: string) =>
      date === CHANNEL_DATE ? EMPTY_FOR_CAMPUS : { success: true, schedules: [SCHEDULE] },
    );
    await openWithSchedulesLoaded();
    expect(dateInput().value).toBe(CHANNEL_DATE);
    await screen.findByText(SINGLE_CAMPUS_SCHEDULE_HINT);

    fireEvent.change(dateInput(), { target: { value: '2026-08-16' } });

    await waitFor(() => expect(scheduleSelect().textContent).toContain('MNL Crowne 9AM'));
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();
  });

  it('shows no hint for an empty list without an emptyReason', async () => {
    (rockGetScheduleOptions as jest.Mock).mockResolvedValue({ success: true, schedules: [] });
    await openWithSchedulesLoaded();

    expect(Array.from(scheduleSelect().options).map((o) => o.value)).toEqual(['AM', 'PM', 'All Day']);
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();
    expect(scheduleSelect()).not.toHaveAttribute('aria-describedby');
  });

  it('hides the hint while the next category loads', async () => {
    let finishLoad: (value: unknown) => void = () => undefined;
    (rockGetScheduleOptions as jest.Mock).mockImplementation((categoryId: number) =>
      categoryId === 10
        ? Promise.resolve(EMPTY_FOR_CAMPUS)
        : new Promise((resolve) => {
            finishLoad = resolve;
          }),
    );
    await openWithSchedulesLoaded();
    await screen.findByText(SINGLE_CAMPUS_SCHEDULE_HINT);

    fireEvent.change(categorySelect(), { target: { value: '20' } });

    await waitFor(() => expect(scheduleSelect().textContent).toContain('Loading existing service times'));
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();

    await act(async () => finishLoad({ success: true, schedules: [SCHEDULE] }));
    await waitFor(() => expect(scheduleSelect().textContent).toContain('MNL Crowne 9AM'));
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();
  });

  it('hides the hint while the next date loads', async () => {
    let finishLoad: (value: unknown) => void = () => undefined;
    (rockGetScheduleOptions as jest.Mock).mockImplementation((_categoryId: number, date: string) =>
      date === CHANNEL_DATE
        ? Promise.resolve(EMPTY_FOR_CAMPUS)
        : new Promise((resolve) => {
            finishLoad = resolve;
          }),
    );
    await openWithSchedulesLoaded();
    expect(dateInput().value).toBe(CHANNEL_DATE);
    await screen.findByText(SINGLE_CAMPUS_SCHEDULE_HINT);

    fireEvent.change(dateInput(), { target: { value: '2026-08-16' } });

    await waitFor(() => expect(scheduleSelect().textContent).toContain('Loading existing service times'));
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();

    await act(async () => finishLoad({ success: true, schedules: [SCHEDULE] }));
    await waitFor(() => expect(scheduleSelect().textContent).toContain('MNL Crowne 9AM'));
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();
  });
});
