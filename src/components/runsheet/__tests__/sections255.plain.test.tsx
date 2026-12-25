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

/**
 * Runsheet 255: a runsheet with no section headings renders the same Classic markup as before the
 * section work. The snapshots were written by this file on the code from before it (main, f94ed335).
 */
import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RunsheetCompareView } from '@/components/runsheet/RunsheetCompareView';
import { RunsheetTableEditor } from '@/components/runsheet/RunsheetTableEditor';
import { RunsheetTableEditor as DiffEditor } from '@/components/runsheet/RunsheetTableEditorDiff';
import { STORAGE_KEY_VIEW_MODE } from '@/lib/userPreferences';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetRunsheetDetailsBatch } from '@/server-actions/rockGetRunsheetDetailsBatch';
import { PLAIN_NAME, plainDetails } from '@/v3/sections/read/plain';

const details = plainDetails();
const columns = details.columns.filter((column) => column.key === 'PLATFORM' || column.key === 'DESCRIPTION');
const OTHER_NAME = PLAIN_NAME.replace('9AM', '11AM');

/** The 11AM service: one longer row, one row gone, one note changed. */
function other() {
  const data = plainDetails();
  data.channelId = 2;
  data.name = OTHER_NAME;
  data.startTime = '10:00 AM';
  data.items = data.items.filter((item) => item.title !== 'The Joy');
  data.items.find((item) => item.title === 'Fast Songs')!.duration = 18;
  data.items.find((item) => item.title === 'Message')!.attributeValues!.DESCRIPTION = 'Series: Still Water';
  return data;
}

const props = {
  channelId: details.channelId,
  channelName: details.name,
  columns,
  initialItems: details.items,
  initialStartTime: details.startTime,
};

beforeEach(() => {
  window.localStorage.clear();
  jest.mocked(rockGetAvailableRunsheetChannels).mockResolvedValue({
    success: true,
    channels: [
      { id: details.channelId, name: details.name, time: '9AM' },
      { id: 2, name: OTHER_NAME, time: '11AM' },
    ],
  } as any);
  jest.mocked(rockGetRunsheetDetailsBatch).mockImplementation(async (ids: number[]) =>
    ids.map((id) => ({ channelId: id, success: true, data: id === 2 ? other() : plainDetails() })) as any,
  );
});

describe('runsheet 255: Classic without sections', () => {
  it.each(['grid', 'cards'])('renders the editor %s view as before', (mode) => {
    window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, mode);
    const { container } = render(<RunsheetTableEditor {...props} />);
    const rows =
      mode === 'grid'
        ? screen.getByTestId('table-overflow-container')
        : container.querySelector('[id^="card_item_"]')!.parentElement;
    expect(rows).toMatchSnapshot();
  });

  it.each(['grid', 'cards'])('renders the service diff %s view as before', async (mode) => {
    window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, mode);
    render(<DiffEditor {...props} readOnly />);
    const choose = await screen.findByRole('button', { name: 'Choose service to diff' });
    await waitFor(() => expect(choose).toBeEnabled());
    fireEvent.click(choose);
    fireEvent.change(screen.getByRole('combobox', { name: 'Diff against service' }), { target: { value: '2' } });
    expect(await screen.findByTestId('inline-service-diff-container')).toMatchSnapshot();
  });

  it('renders the card editor as before', () => {
    window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, 'cards');
    const { container } = render(<RunsheetTableEditor {...props} />);
    fireEvent.click(Array.from(container.querySelectorAll('h4')).find((title) => title.textContent === 'MC1')!);
    // The editor is drawn over the page, after the runsheet.
    expect(screen.getByText(/^Edit Card #/).closest('.fixed')).toMatchSnapshot();
  });

  it('renders the compare view as before', async () => {
    const { container } = render(<RunsheetCompareView channelIds={[details.channelId, 2]} onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getAllByText('11AM').length).toBeGreaterThan(0));
    // The list of rows under the toolbar.
    expect(container.querySelector('table')!.closest('.flex-1')).toMatchSnapshot();
  });
});
