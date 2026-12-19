/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { configure, fireEvent, render, screen, within } from '@testing-library/react';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { Harness, clearMedia } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });

jest.mock('@/v3/editor/styles', () => ({}));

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
  it('offers a Timeline / Table switch and starts on the timeline', () => {
    render(<Harness plan={VIEWER} initial={{}} />);
    const layout = screen.getByRole('group', { name: 'Workspace layout' });
    expect(within(layout).getByRole('button', { name: /Timeline/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(layout).getByRole('button', { name: /Table/ })).toBeInTheDocument();
    expect(within(layout).queryByRole('button', { name: /Bulk edit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows every column with values and nothing to edit', () => {
    render(<Harness plan={VIEWER} initial={{}} />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Workspace layout' })).getByRole('button', { name: /Table/ }));
    const grid = screen.getByRole('table', { name: 'Runsheet table' });
    const labels = within(grid).getAllByRole('columnheader').map((h) => h.getAttribute('data-key'));
    expect(labels.length).toBeGreaterThan(4);
    expect(within(grid).getByText('Runsheet Huddle')).toBeInTheDocument();
    expect(within(grid).queryAllByRole('textbox')).toHaveLength(0);
    expect(grid.querySelectorAll('input, [contenteditable="true"]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Cells save as you type/)).not.toBeInTheDocument();
  });

  it('keeps Bulk edit for editors', () => {
    render(<Harness plan={fixturePlan({ canEdit: true })} initial={{}} />);
    const layout = screen.getByRole('group', { name: 'Workspace layout' });
    expect(within(layout).getByRole('button', { name: /Bulk edit/ })).toBeInTheDocument();
    fireEvent.click(within(layout).getByRole('button', { name: /Bulk edit/ }));
    expect(screen.getByRole('table', { name: 'Bulk edit grid' })).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Bulk edit grid' })).getAllByRole('textbox').length).toBeGreaterThan(0);
  });
});
