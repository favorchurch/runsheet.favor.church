/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo } from 'react';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import { useActivityEditing, type UseActivityEditingOptions } from '@/v3/editor/useActivityEditing';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { gridColumns, nextCell } from '../BulkGrid';

// A loaded runner can take past the 1 s default for debounced saves and searches (250 ms) to settle.
configure({ asyncUtilTimeout: 4000 });
jest.setTimeout(20_000);

jest.mock('@/v3/editor/styles', () => ({}));

const HISTORY = { recorded: false, reason: 'unconfigured' as const };
const ok = async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY });
const never = () => new Promise<SaveFieldResult>(() => undefined);

function Harness({ save, initial = { layout: 'bulk' } }: { save: UseActivityEditingOptions['save']; initial?: UseActivityEditingOptions['initial'] }) {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const editing = useActivityEditing({ plan, save, initial, debounceMs: 10 });
  return <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec" actions={actions} offline={false} {...editing} />;
}

const grid = () => screen.getByRole('table');
const minutes = (title: string) => within(grid()).getByRole('textbox', { name: `Minutes, ${title}` });
const startOf = (rowIndex: number) => within(grid()).getAllByRole('row')[rowIndex + 1].querySelectorAll('td')[0];
const setMatchMedia = (matches: boolean | undefined) => {
  if (matches === undefined) delete (window as { matchMedia?: unknown }).matchMedia;
  else window.matchMedia = ((query: string) => ({ matches, media: query, addEventListener: jest.fn(), removeEventListener: jest.fn() })) as never;
};

afterEach(() => setMatchMedia(undefined));

describe('nextCell', () => {
  const size = { rows: 3, cols: 4 };
  it('moves across with Tab, wrapping to the next row, and down with Enter', () => {
    expect(nextCell({ row: 0, col: 0 }, 'Tab', size)).toEqual({ row: 0, col: 1 });
    expect(nextCell({ row: 0, col: 3 }, 'Tab', size)).toEqual({ row: 1, col: 0 });
    expect(nextCell({ row: 1, col: 0 }, 'ShiftTab', size)).toEqual({ row: 0, col: 3 });
    expect(nextCell({ row: 1, col: 2 }, 'Enter', size)).toEqual({ row: 2, col: 2 });
  });
  it('stops at the edges of the grid', () => {
    expect(nextCell({ row: 2, col: 3 }, 'Tab', size)).toBeNull();
    expect(nextCell({ row: 0, col: 0 }, 'ShiftTab', size)).toBeNull();
    expect(nextCell({ row: 2, col: 1 }, 'Enter', size)).toBeNull();
  });
});

describe('gridColumns', () => {
  it('puts the activity, minutes, detail and then each team note in order', () => {
    expect(gridColumns(fixturePlan({ canEdit: true })).map((c) => c.label)).toEqual([
      'Activity',
      'Min',
      'Detail',
      'Main instrument',
      'LED / Live screens',
      'Overlay / Broadcast',
      'Lighting',
      'Audio',
    ]);
  });
});

describe('bulk edit', () => {
  it('shows the same plan as a grid with a sticky activity column and read-only start and people', () => {
    render(<Harness save={ok} />);
    const headers = within(grid()).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers.slice(0, 5)).toEqual(['Activity', 'Start', 'Min', 'People', 'Detail']);
    expect(within(grid()).getAllByRole('columnheader')[0]).toHaveClass('v3-bk-sticky');
    expect(within(grid()).getAllByRole('rowheader')[0]).toHaveClass('v3-bk-sticky');
    expect(within(grid()).getAllByRole('row')).toHaveLength(14);
    expect(startOf(0)).toHaveTextContent('8:00 AM');
    expect(screen.getByText('13 activities · Planned end 10:46 AM')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
  });

  it('saves a cell as it is typed and moves later starts at once', async () => {
    const save = jest.fn(ok);
    render(<Harness save={save} />);
    fireEvent.change(minutes('Sermon'), { target: { value: '47' } });
    expect(startOf(11)).toHaveTextContent('10:31 AM');
    expect(screen.getByText('13 activities · Planned end 10:48 AM')).toBeInTheDocument();
    await waitFor(() => expect(save).toHaveBeenCalledWith({ itemId: 11, field: 'DURATION', baseValue: '45', value: '47' }));
  });

  it('moves across with Tab, down with Enter, and opens a text cell for typing', async () => {
    render(<Harness save={ok} />);
    const title1 = within(grid()).getByRole('textbox', { name: 'Activity title, row 1' });
    title1.focus();
    fireEvent.keyDown(title1, { key: 'Tab' });
    expect(minutes('Runsheet Huddle')).toHaveFocus();
    fireEvent.keyDown(minutes('Runsheet Huddle'), { key: 'Enter' });
    expect(minutes('All-In Huddle')).toHaveFocus();
    fireEvent.keyDown(minutes('All-In Huddle'), { key: 'Tab', shiftKey: true });
    expect(within(grid()).getByRole('textbox', { name: 'Activity title, row 2' })).toHaveFocus();

    fireEvent.keyDown(within(grid()).getByRole('textbox', { name: 'Activity title, row 2' }), { key: 'Enter' });
    expect(within(grid()).getByRole('textbox', { name: 'Activity title, row 3' })).toHaveFocus();

    fireEvent.keyDown(minutes('Runsheet Huddle'), { key: 'Tab' });
    const detail = await screen.findByRole('textbox', { name: 'Detail, Runsheet Huddle' });
    expect(detail).toHaveAttribute('contenteditable', 'true');
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeInTheDocument();
  });

  it('tints a cell that did not save and says so', async () => {
    const save = jest.fn(async (): Promise<SaveFieldResult> => ({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }));
    render(<Harness save={save} />);
    fireEvent.change(minutes('Doors Open'), { target: { value: '30' } });
    expect(await screen.findByRole('button', { name: '1 not saved · Retry' })).toBeInTheDocument();
    const cell = minutes('Doors Open').closest('td')!;
    expect(cell).toHaveClass('v3-bk-bad');
    expect(cell).toHaveTextContent('Not saved');
    expect(minutes('Pre-roll Starts').closest('td')).not.toHaveClass('v3-bk-bad');
  });

  it('a minutes cell cleared before it is sent is tinted, not sent, and goes back to the last valid value on blur', async () => {
    const save = jest.fn(ok);
    render(<Harness save={save} />);
    fireEvent.change(minutes('Sermon'), { target: { value: '47' } });
    fireEvent.change(minutes('Sermon'), { target: { value: '' } });
    expect(minutes('Sermon').closest('td')).toHaveClass('v3-bk-bad');
    expect(startOf(11)).toHaveTextContent('10:31 AM');
    await new Promise((r) => setTimeout(r, 50));
    expect(save).not.toHaveBeenCalled();

    fireEvent.blur(minutes('Sermon'));
    expect(minutes('Sermon')).toHaveValue('47');
    await waitFor(() => expect(save).toHaveBeenCalledWith({ itemId: 11, field: 'DURATION', baseValue: '45', value: '47' }));
  });

  it('switching to Timeline while a minutes cell is cleared saves the last valid value', async () => {
    const save = jest.fn(ok);
    render(<Harness save={save} />);
    fireEvent.change(minutes('Sermon'), { target: { value: '47' } });
    fireEvent.change(minutes('Sermon'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ itemId: 11, field: 'DURATION', baseValue: '45', value: '47' }));
    await waitFor(() => expect(document.querySelector('.v3-svc-tools .v3-sync')).toHaveTextContent('Saved'));
  });

  it('shows a title conflict under the cell, and Keep mine sends over their value on purpose', async () => {
    const save = jest
      .fn<Promise<SaveFieldResult>, [FieldSaveRequest]>()
      .mockResolvedValueOnce({ status: 'conflict', itemId: 11, field: 'ACTIVITYTITLE', theirs: 'Message', by: { personId: 2, displayName: 'Paolo Reyes', changedAt: '' } })
      .mockImplementation(ok);
    render(<Harness save={save} />);
    fireEvent.change(within(grid()).getByRole('textbox', { name: 'Activity title, row 11' }), { target: { value: 'Sermon part 3' } });
    const note = await within(grid()).findByRole('alert');
    expect(note).toHaveTextContent('Paolo Reyes changed Activity while you were typing.');
    expect(note.closest('th')).toHaveClass('v3-bk-bad');
    fireEvent.click(within(note).getByRole('button', { name: 'Keep mine' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][0]).toEqual({ itemId: 11, field: 'ACTIVITYTITLE', baseValue: 'Message', value: 'Sermon part 3' });
  });

  it('keeps unsaved work when switching between Timeline and Bulk edit', async () => {
    render(<Harness save={never} />);
    fireEvent.change(within(grid()).getByRole('textbox', { name: 'Activity title, row 11' }), { target: { value: 'Message' } });
    fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
    const flow = screen.getByRole('list', { name: 'Service flow' });
    expect(within(flow).getByText('Message')).toBeInTheDocument();
    expect(document.querySelector('.v3-svc-tools .v3-sync')).toHaveTextContent('Saving');
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Bulk edit' }));
    });
    expect(within(grid()).getByRole('textbox', { name: 'Activity title, row 11' })).toHaveValue('Message');
  });

  it('is not offered under 900: the timeline shows instead', () => {
    setMatchMedia(false);
    render(<Harness save={ok} />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Service flow' })).toBeInTheDocument();
  });

  it('is available at 900 and up', () => {
    setMatchMedia(true);
    render(<Harness save={ok} />);
    expect(screen.getByRole('table')).toBeInTheDocument();
  });
});
