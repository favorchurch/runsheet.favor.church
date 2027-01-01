/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { configure, fireEvent, render, screen, within } from '@testing-library/react';
import { OfflineWorkspace, type OfflineServer } from '@/v3/offline/OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '@/v3/offline/store';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { Harness, clearMedia } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));

// #305: view-only people get the table layout with editing off, like the old view. Editors are unchanged.
const VIEWER = fixturePlan({ canEdit: false });

beforeEach(() => {
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

describe('read-only table for view-only people (#305)', () => {
  it('offers the Cards and Table buttons and starts on Cards', () => {
    render(<Harness plan={VIEWER} initial={{}} />);
    const layout = screen.getByRole('group', { name: 'View' });
    expect(within(layout).getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(layout).getAllByRole('button').map((button) => button.textContent)).toEqual(['Cards', 'Table']);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows every column with values and nothing to edit', () => {
    render(<Harness plan={VIEWER} initial={{}} />);
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
    const grid = screen.getByRole('table', { name: 'Runsheet table' });
    const labels = within(grid).getAllByRole('columnheader').map((h) => h.getAttribute('data-key'));
    expect(labels.length).toBeGreaterThan(4);
    expect(within(grid).getByText('Runsheet Huddle')).toBeInTheDocument();
    expect(within(grid).queryAllByRole('textbox')).toHaveLength(0);
    expect(grid.querySelectorAll('input, [contenteditable="true"]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Cells save as you type/)).not.toBeInTheDocument();
  });

  it('keeps the cells editable for editors', () => {
    render(<Harness plan={fixturePlan({ canEdit: true })} initial={{}} />);
    const layout = screen.getByRole('group', { name: 'View' });
    expect(within(layout).getByRole('button', { name: 'Table' })).toBeInTheDocument();
    fireEvent.click(within(layout).getByRole('button', { name: 'Table' }));
    expect(screen.getByRole('table', { name: 'Table grid' })).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Table grid' })).getAllByRole('textbox').length).toBeGreaterThan(0);
  });

  it('shows songs and cell links as read-only, omits tools and cell menu, and keeps zoom and Activity pin working (S3)', () => {
    const fastSongs = VIEWER.activities[5];
    const linkedViewer = {
      ...VIEWER,
      activities: VIEWER.activities.map((a, i) =>
        i === 2 ? { ...a, detail: '<p>Final checks.</p><a href="https://example.org" data-cell-url="https://example.org" target="_blank" rel="noopener noreferrer" class="runsheet-cell-link">https://example.org</a>' } : a,
      ),
    };
    render(<Harness plan={linkedViewer} initial={{ layout: 'bulk' }} songs={{ [fastSongs.id]: [{ id: 1, title: 'Morning Mercies', key: 'G' }] }} />);
    const grid = screen.getByRole('table', { name: 'Runsheet table' });

    // Songs still show, read-only (no button), with a text space between title and key.
    const songLine = within(grid).getByText('Morning Mercies').closest('.v3-bk-song');
    expect(songLine?.textContent).toBe('Morning Mercies Original key G');
    expect(within(grid).queryByRole('button', { name: /Morning Mercies/ })).not.toBeInTheDocument();

    // Link chip renders read-only with no remove button.
    const link = within(grid).getByRole('link', { name: 'Open example.org' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(within(grid).queryByRole('button', { name: 'Remove link' })).not.toBeInTheDocument();

    // No Undo/Redo tools, no cell menu on right-click.
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    const detailCell = grid.querySelector<HTMLElement>('tbody tr:nth-child(3) td:nth-child(4)')!;
    fireEvent.contextMenu(detailCell);
    expect(screen.queryByRole('group', { name: /cell and row actions/i })).not.toBeInTheDocument();

    // Pin toggle works for viewers.
    const pin = within(grid).getByRole('button', { name: 'Pin the Activity column' });
    expect(pin).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(pin);
    expect(pin).toHaveAttribute('aria-pressed', 'false');
    expect(grid).toHaveAttribute('data-free');

    // Zoom works for viewers via Ctrl+wheel.
    const wrap = screen.getByRole('region', { name: /^Table view\./ });
    fireEvent.wheel(wrap, { deltaY: -100, ctrlKey: true });
    expect(screen.getByRole('button', { name: /Zoom/ })).toBeInTheDocument();
  });

  it('passes baseSongs through OfflineWorkspace for view-only users', () => {
    const fastSongs = VIEWER.activities[5];
    const server: OfflineServer = {
      saveField: jest.fn(),
      actions: fixtureActions(VIEWER),
      applyBatch: jest.fn(async () => ({ success: true, results: [] })),
      loadPlan: jest.fn(async () => VIEWER),
    };
    render(
      <OfflineWorkspace
        plan={VIEWER}
        songs={{ [fastSongs.id]: [{ id: 1, title: 'Morning Mercies', key: 'G' }] }}
        title="Sunday Service"
        sub="Sun 13 Dec · Manila"
        identity={{ personId: 4021, campus: 'MNL' }}
        server={server}
        store={new OfflineStore(createMemoryArea())}
        offline={false}
      />,
    );
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
    const grid = screen.getByRole('table', { name: 'Runsheet table' });
    expect(within(grid).getByText('Morning Mercies').closest('.v3-bk-song')?.textContent).toBe('Morning Mercies Original key G');
    expect(within(grid).queryByRole('button', { name: /Morning Mercies/ })).not.toBeInTheDocument();
  });
  it('omits the library key from a keyed activity song', () => {
    const target = VIEWER.activities[5];
    const plan = { ...VIEWER, activities: VIEWER.activities.map((a) => a.id === target.id ? { ...a, titleText: 'Joy (Bb-B)', title: 'Joy (Bb-B)' } : a) };
    render(<Harness plan={plan} initial={{ layout: 'bulk' }} songs={{ [target.id]: [{ id: 1, title: 'Morning Mercies', key: 'G' }] }} />);
    const song = screen.getByText('Morning Mercies').closest('.v3-bk-song');
    expect(song).toHaveTextContent('Morning Mercies');
    expect(song?.textContent).toBe('Morning Mercies');
  });

});
