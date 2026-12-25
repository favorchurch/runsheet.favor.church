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

jest.mock('@/components/runsheet/RichTextContent', () => ({
  RichTextContent: ({ value }: { value: string }) => <span>{value}</span>,
}));

/** Runsheet 255: section headings in Classic's service diff and compare view. */
import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RunsheetCompareView } from '@/components/runsheet/RunsheetCompareView';
import { RunsheetTableEditor as DiffEditor } from '@/components/runsheet/RunsheetTableEditorDiff';
import { STORAGE_KEY_VIEW_MODE } from '@/lib/userPreferences';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetRunsheetDetailsBatch } from '@/server-actions/rockGetRunsheetDetailsBatch';
import type { RunsheetItemRow } from '@/types/Runsheet';
import { ROCK_PERSON_FIELD_TYPE_ID } from '@/constants/runsheetColumns';

const columns = [{ id: 101, key: 'DESCRIPTION', name: 'Detail' }];
const NINE = 'MNL Crowne // November 22, 2026 // 9AM';
const ELEVEN = 'MNL Crowne // November 22, 2026 // 11AM';

const row = (id: number, title: string, duration: number, section = '', note = ''): RunsheetItemRow => ({
  id,
  title,
  // Positions from 1, as Rock holds them: anything else reads as an unsaved reorder, which blocks the diff.
  order: id % 10,
  duration,
  attributeValues: { ACTIVITYTITLE: title, DESCRIPTION: note, ...(section ? { SECTION: section } : {}) },
});

/** A heading and an activity share the title "Welcome". Songs overruns its 10 minutes. */
const service = (base: number, songsTime: string) => [
  row(base + 1, 'Songs', 7, songsTime, 'Band note'),
  row(base + 2, 'Joy', 16),
  row(base + 3, 'Welcome', 0, 'none', 'Heading note'),
  row(base + 4, 'Welcome', 5, '', 'Activity note'),
];

const sheets: Record<number, { name: string; startTime: string; items: RunsheetItemRow[] }> = {
  1: { name: NINE, startTime: '8:00:00 AM', items: service(10, 'end:10') },
  2: { name: ELEVEN, startTime: '10:00:00 AM', items: service(20, 'length:20') },
};

beforeEach(() => {
  window.localStorage.clear();
  jest.clearAllMocks();
  jest.mocked(rockGetAvailableRunsheetChannels).mockResolvedValue({
    success: true,
    channels: [
      { id: 1, name: NINE, time: '9AM' },
      { id: 2, name: ELEVEN, time: '11AM' },
    ],
  } as any);
  jest.mocked(rockGetRunsheetDetailsBatch).mockImplementation(
    async (ids: number[]) =>
      ids.map((id) => ({ channelId: id, success: true, data: { channelId: id, contentChannelTypeId: 13, columns, ...sheets[id] } })) as any,
  );
  jest.mocked(rockBulkSaveRunsheetItems).mockResolvedValue({ success: true } as any);
});

async function openDiff(mode: 'grid' | 'cards') {
  window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, mode);
  render(<DiffEditor channelId={1} channelName={NINE} columns={columns} initialItems={sheets[1].items} initialStartTime="8:00:00 AM" readOnly />);
  const choose = await screen.findByRole('button', { name: 'Choose service to diff' });
  await waitFor(() => expect(choose).toBeEnabled());
  fireEvent.click(choose);
  fireEvent.change(screen.getByRole('combobox', { name: 'Diff against service' }), { target: { value: '2' } });
  return screen.findByTestId('inline-service-diff-container');
}

describe('runsheet 255: the Classic service diff', () => {
  it('shows a heading row with both set times and no start', async () => {
    const diff = await openDiff('grid');
    const headings = diff.querySelectorAll('tbody tr[data-section]');
    expect(headings[0]).toHaveAttribute('data-row-status', 'matched');
    const [start, duration] = Array.from((headings[0] as HTMLTableRowElement).cells);
    expect(start.textContent).toBe('');
    expect(duration.textContent).toBe('(Ends 8:10 AM)20 min');
  });

  it('shows a heading card with a set time and no start', async () => {
    const diff = await openDiff('cards');
    const card = diff.querySelector<HTMLElement>('[data-testid="diff-card"][data-section]')!;
    expect(card.textContent).not.toContain('00:00:00');
    expect(card.textContent).not.toContain('Start Time');
    expect(within(card).getByText('Set time')).toBeInTheDocument();
  });

  it('leaves the set time out of a heading card that has none', async () => {
    const diff = await openDiff('cards');
    const [, welcome] = Array.from(diff.querySelectorAll<HTMLElement>('[data-testid="diff-card"][data-section]'));
    expect(within(welcome).getByRole('heading').textContent).toBe('Welcome');
    expect(within(welcome).getByText('Activity Title')).toBeInTheDocument();
    expect(within(welcome).queryByText('Set time')).toBeNull();
  });

  it.each([
    ['set here and removed in the other', 'end:10', 'none', 'removed', '(Ends 8:10 AM)'],
    ['set only in the other', 'none', 'length:20', 'added', '20 min'],
  ])('keeps the set time of a heading %s, with the change marked', async (_case, here, there, status, shown) => {
    window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, 'cards');
    const readers = {
      channels: async () => ({ success: true, channels: [{ id: 2, name: ELEVEN, time: '11AM' }] }),
      sheets: async () => [
        {
          channelId: 2,
          success: true,
          data: { channelId: 2, name: ELEVEN, contentChannelTypeId: 13, columns, startTime: '8:00:00 AM', items: [row(21, 'Songs', 0, there)] },
        },
      ],
    };
    render(
      <DiffEditor channelId={1} channelName={NINE} columns={columns} initialItems={[row(11, 'Songs', 0, here)]} initialStartTime="8:00:00 AM" readOnly readers={readers} />,
    );
    const choose = await screen.findByRole('button', { name: 'Choose service to diff' });
    await waitFor(() => expect(choose).toBeEnabled());
    fireEvent.click(choose);
    fireEvent.change(screen.getByRole('combobox', { name: 'Diff against service' }), { target: { value: '2' } });
    const diff = await screen.findByTestId('inline-service-diff-container');
    const field = diff.querySelector<HTMLElement>('[data-testid="diff-card"][data-section] [data-diff-field="Set time"]')!;
    expect(field.querySelector('[data-diff-status]')).toHaveAttribute('data-diff-status', status);
    expect(field.querySelector(`[data-diff-part="${status}"]`)).toHaveTextContent(shown);
  });
});

describe('runsheet 255: where the service diff reads from', () => {
  it('reads the sibling list and the chosen service from the server by default', async () => {
    await openDiff('grid');
    expect(rockGetAvailableRunsheetChannels).toHaveBeenCalledWith(false);
    expect(rockGetRunsheetDetailsBatch).toHaveBeenCalledWith([2]);
  });

  it('reads both from the readers it is given instead, and from no server action', async () => {
    const readers = {
      channels: jest.fn(async () => ({ success: true, channels: [{ id: 2, name: ELEVEN, time: 'Made up' }] })),
      sheets: jest.fn(async () => [
        {
          channelId: 2,
          success: true,
          data: { channelId: 2, name: ELEVEN, contentChannelTypeId: 13, columns, startTime: '10:00:00 AM', items: [row(21, 'Only in the readers', 5)] },
        },
      ]),
    };
    window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, 'grid');
    render(<DiffEditor channelId={1} channelName={NINE} columns={columns} initialItems={sheets[1].items} readOnly readers={readers} />);
    const choose = await screen.findByRole('button', { name: 'Choose service to diff' });
    await waitFor(() => expect(choose).toBeEnabled());
    fireEvent.click(choose);
    fireEvent.change(screen.getByRole('combobox', { name: 'Diff against service' }), { target: { value: '2' } });
    const diff = await screen.findByTestId('inline-service-diff-container');
    expect(within(diff).getByText('Only in the readers')).toBeInTheDocument();
    expect(readers.sheets).toHaveBeenCalledWith([2]);
    expect(readers.channels).toHaveBeenCalledWith(false);
    expect(rockGetAvailableRunsheetChannels).not.toHaveBeenCalled();
    expect(rockGetRunsheetDetailsBatch).not.toHaveBeenCalled();
  });
});

describe('runsheet 255: Classic compare', () => {
  async function openCompare() {
    const view = render(<RunsheetCompareView channelIds={[1, 2]} onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getAllByText('11AM').length).toBeGreaterThan(0));
    const segments = Array.from(view.container.querySelector('table')!.closest('.flex-1')!.children) as HTMLElement[];
    const lines = (segment: HTMLElement) =>
      Array.from(segment.querySelectorAll('tbody tr')).map((tr) => Array.from(tr.children).map((cell) => cell.textContent));
    return { segments, lines };
  }

  it('gives each heading a band with its set times, apart from an activity of the same title', async () => {
    const { segments, lines } = await openCompare();
    expect(segments.map((segment) => segment.hasAttribute('data-section'))).toEqual([true, false, true, false]);
    expect(lines(segments[0])).toEqual([
      ['Set time', 'Ends 8:10 AM', '20 min'],
      ['Detail', 'Band note', 'Band note'],
    ]);
    // A heading with no set time shows the fields it holds, and no time.
    expect(lines(segments[2])).toEqual([['Detail', 'Heading note', 'Heading note']]);
  });

  it('starts the row after a section where the section ends, not where its songs do', async () => {
    const { segments, lines } = await openCompare();
    expect(lines(segments[3])[0]).toEqual(['Start Time', '8:10:00 AM', '10:20:00 AM']);
  });

  it('offers no editing of a set time', async () => {
    const { segments } = await openCompare();
    fireEvent.click(within(segments[0]).getByText('Ends 8:10 AM'));
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('keeps a heading field on screen while clearing it is unsaved', async () => {
    const { segments, lines } = await openCompare();
    for (let left = 2; left > 0; left--) {
      fireEvent.click(within(segments[2]).getAllByText('Heading note')[0]);
      const box = screen.getByRole('textbox');
      fireEvent.change(box, { target: { value: '' } });
      fireEvent.blur(box);
    }
    // Both cells show as empty, and are still there to type back into.
    expect(lines(segments[2])).toEqual([['Detail', '—', '—']]);
  });

  it('shows only what differs on a heading when asked', async () => {
    const { segments } = await openCompare();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show Differences Only' }));
    const bands = Array.from(segments[0].parentElement!.querySelectorAll<HTMLElement>('[data-section]'));
    expect(bands).toHaveLength(1);
    expect(Array.from(bands[0].querySelectorAll('tbody tr td:first-child')).map((cell) => cell.textContent)).toEqual([
      'Set time',
    ]);
  });

  it('saves an edit on the row it was made on and leaves SECTION unwritten', async () => {
    const { segments } = await openCompare();
    for (const [segment, note] of [
      [segments[2], 'Heading note'],
      [segments[3], 'Activity note'],
    ] as const) {
      fireEvent.click(within(segment).getAllByText(note)[0]);
      const box = screen.getByRole('textbox');
      fireEvent.change(box, { target: { value: `${note}, new` } });
      fireEvent.blur(box);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save Comparison Edits' }));
    await waitFor(() => expect(rockBulkSaveRunsheetItems).toHaveBeenCalled());
    const sent = jest.mocked(rockBulkSaveRunsheetItems).mock.calls[0][1];
    expect(sent.map((item) => [item.id, item.attributeValues!.DESCRIPTION, item.attributeValues!.SECTION, item.changedKeys])).toEqual([
      [13, 'Heading note, new', 'none', ['DESCRIPTION']],
      [14, 'Activity note, new', undefined, ['DESCRIPTION']],
    ]);
  });
});

describe('runsheet 255: Classic compare with roster rows', () => {
  const person = { id: 102, key: 'PLATFORM', name: 'Platform', fieldTypeId: ROCK_PERSON_FIELD_TYPE_ID };

  beforeEach(() => {
    const roster = (id: number, name: string): RunsheetItemRow => ({
      ...row(id, 'Roster: Music Director', 0),
      attributeValues: { ACTIVITYTITLE: 'Roster: Music Director', PLATFORM: name },
    });
    const items = (base: number, name: string) => [row(base + 1, 'Roster: Band', 0, 'none', 'Heading note'), roster(base + 2, name)];
    jest.mocked(rockGetRunsheetDetailsBatch).mockImplementation(
      async (ids: number[]) =>
        ids.map((id) => ({
          channelId: id,
          success: true,
          data: { channelId: id, contentChannelTypeId: 13, columns: [...columns, person], ...sheets[id], items: items(id * 10, id === 1 ? 'Sam' : 'Alex') },
        })) as any,
    );
  });

  it('shows who holds a role in each service, and keeps a heading that starts "Roster:" a heading', async () => {
    const view = render(<RunsheetCompareView channelIds={[1, 2]} onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getAllByText('11AM').length).toBeGreaterThan(0));
    const segments = Array.from(view.container.querySelector('table')!.closest('.flex-1')!.children) as HTMLElement[];
    expect(segments.map((segment) => segment.hasAttribute('data-section'))).toEqual([true, false]);
    expect(within(segments[0]).getByText('Roster: Band')).toBeInTheDocument();
    expect(within(segments[1]).getByText('Music Director')).toBeInTheDocument();
    expect(Array.from(segments[1].querySelectorAll('tbody td')).map((cell) => cell.textContent)).toEqual(['Assigned', 'Sam', 'Alex']);
  });
});

describe('runsheet 255: Classic compare with a title that reads like a heading key', () => {
  beforeEach(() => {
    const items = (base: number) => [row(base + 1, 'Songs', 0, 'end:10', 'Heading note'), row(base + 2, 'section::Songs', 5, '', 'Activity note')];
    jest.mocked(rockGetRunsheetDetailsBatch).mockImplementation(
      async (ids: number[]) =>
        ids.map((id) => ({ channelId: id, success: true, data: { channelId: id, contentChannelTypeId: 13, columns, ...sheets[id], items: items(id * 10) } })) as any,
    );
  });

  it('keeps a heading "Songs" and an activity "section::Songs" apart, and saves each to its own item', async () => {
    const view = render(<RunsheetCompareView channelIds={[1, 2]} onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getAllByText('11AM').length).toBeGreaterThan(0));
    const segments = Array.from(view.container.querySelector('table')!.closest('.flex-1')!.children) as HTMLElement[];
    expect(segments.map((segment) => segment.hasAttribute('data-section'))).toEqual([true, false]);
    expect(within(segments[0]).getByText('Songs')).toBeInTheDocument();
    expect(within(segments[1]).getByText('section::Songs')).toBeInTheDocument();

    for (const [segment, note] of [
      [segments[0], 'Heading note'],
      [segments[1], 'Activity note'],
    ] as const) {
      fireEvent.click(within(segment).getAllByText(note)[0]);
      const box = screen.getByRole('textbox');
      fireEvent.change(box, { target: { value: `${note}, new` } });
      fireEvent.blur(box);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save Comparison Edits' }));
    await waitFor(() => expect(rockBulkSaveRunsheetItems).toHaveBeenCalled());
    const sent = jest.mocked(rockBulkSaveRunsheetItems).mock.calls[0][1];
    expect(sent.map((item) => [item.id, item.attributeValues!.DESCRIPTION])).toEqual([
      [11, 'Heading note, new'],
      [12, 'Activity note, new'],
    ]);
  });
});
