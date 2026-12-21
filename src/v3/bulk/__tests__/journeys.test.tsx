/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { Harness, MANILA, UPCOMING, clearMedia, mockMedia, never } from '../__fixtures__/harness';

/*
 * Revision 6 journeys on the bulk grid (prototype journey.mjs): J7 (no bypass through Bulk edit),
 * J10 to J14 (phone grid editing, pending work across Timeline, cell bar, Min ripple) and J16
 * (desktop keyboard on an upcoming service).
 */

jest.mock('@/v3/editor/styles', () => ({}));

const grid = () => screen.queryByRole('table', { name: 'Bulk edit grid' });
const cell = (name: string) => within(grid()!).getByRole('textbox', { name });
const bar = () => screen.queryByRole('toolbar', { name: 'Cell navigation' });
const chip = () => document.querySelector('.v3-svc-tools .v3-sync');
const AUDIO_EDIT = [{ itemId: 7, field: 'AUDIO', value: '<p>Handheld 2, lectern mic muted</p>' }];

/** A rich cell is open for typing once its editor has mounted with focus: selected, then F2. */
async function openText(name: string) {
  const td = cell(name).closest('td')!;
  act(() => td.focus());
  fireEvent.keyDown(td, { key: 'F2' });
  await waitFor(() => expect(within(grid()!).getByRole('textbox', { name })).toHaveAttribute('contenteditable', 'true'));
  return within(grid()!).getByRole('textbox', { name });
}

beforeEach(() => {
  // A running service opens at its campus time line; jsdom does not scroll.
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => clearMedia());

it('J7: a planner on a running service reaches the grid at once (no read-first, Rico 2026-12-20)', () => {
  mockMedia({ touch: true });
  render(<Harness schedule={MANILA} editing={false} initial={{ layout: 'bulk' }} />);
  expect(grid()).toBeInTheDocument();
  expect(screen.queryByText('Editing is off during the service')).toBeNull();
});

it('J10: typing in a cell on a phone marks it pending, says Saving, and brings up the cell bar', async () => {
  mockMedia({ touch: true });
  render(<Harness schedule={MANILA} editing save={never} initial={{ layout: 'bulk', edits: AUDIO_EDIT }} />);
  const td = cell('Audio, MC1').closest('td')!;
  expect(td).toHaveClass('v3-bk-pend');
  await waitFor(() => expect(chip()).toHaveTextContent('Saving'));
  await openText('Audio, MC1');
  expect(bar()).toHaveTextContent('Audio · Saving');
  expect(bar()).toHaveTextContent('MC1');
  expect(document.querySelector('.v3-bk')).toHaveAttribute('data-kb');
});

it('J11 and J12: switching to Timeline while saving keeps the change, which then saves', async () => {
  let release: () => void = () => undefined;
  const save = jest.fn(
    (r: FieldSaveRequest) =>
      new Promise<SaveFieldResult>((done) => {
        release = () => done({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unconfigured' } });
      }),
  );
  render(<Harness schedule={MANILA} editing save={save} initial={{ layout: 'bulk', edits: AUDIO_EDIT }} />);
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ itemId: 7, field: 'AUDIO', value: '<p>Handheld 2, lectern mic muted</p>' })));
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
  expect(grid()).toBeNull();
  expect(chip()).toHaveTextContent('Saving');
  await act(async () => release());
  await waitFor(() => expect(chip()).toHaveTextContent('Saved'));
  fireEvent.click(screen.getByRole('button', { name: 'Bulk edit' }));
  expect(cell('Audio, MC1')).toHaveTextContent('Handheld 2, lectern mic muted');
  expect(cell('Audio, MC1').closest('td')).not.toHaveClass('v3-bk-pend');
});

it('J13: the cell bar moves to the next cell, down the column and back, opens a text keyboard for Duration (it takes "3:17"), and Done hides it', async () => {
  mockMedia({ touch: true });
  render(<Harness schedule={MANILA} editing />);
  await openText('Main instrument, Fast Songs');
  fireEvent.click(screen.getByRole('button', { name: 'Next cell' }));
  await waitFor(() => expect(bar()).toHaveTextContent('LED / Live screens'));
  expect(within(grid()!).getByRole('textbox', { name: 'LED / Live screens, Fast Songs' })).toHaveAttribute('contenteditable', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Same column, next activity' }));
  await waitFor(() => expect(within(grid()!).getByRole('textbox', { name: 'LED / Live screens, MC1' })).toHaveAttribute('contenteditable', 'true'));
  fireEvent.click(screen.getByRole('button', { name: 'Previous cell' }));
  await waitFor(() => expect(within(grid()!).getByRole('textbox', { name: 'Main instrument, MC1' })).toHaveAttribute('contenteditable', 'true'));
  expect(bar()).toHaveTextContent('MC1');

  const min = cell('Duration, MC2');
  act(() => min.closest('td')!.focus());
  fireEvent.keyDown(min.closest('td')!, { key: 'F2' });
  expect(min).toHaveFocus();
  expect(min).toHaveAttribute('inputmode', 'text');
  expect(bar()).toHaveTextContent('Duration');
  fireEvent.click(screen.getByRole('button', { name: 'Hide keyboard' }));
  await waitFor(() => expect(bar()).toBeNull());
  expect(document.querySelector('.v3-bk')).not.toHaveAttribute('data-kb');
});

it('J14: a Duration edit in the grid moves the later starts and the planned end at once', () => {
  render(<Harness schedule={MANILA} editing />);
  fireEvent.change(cell('Duration, MC2'), { target: { value: '7' } });
  const justAMinute = cell('Activity title, row 10').closest('tr')!;
  expect(justAMinute.querySelector('th .tc-act-time')).toHaveTextContent('9:45 AM');
  expect(screen.getByText('13 activities · Planned end 10:48 AM')).toBeInTheDocument();
});

it('J16: on the desktop Tab moves across, Enter commits and selects the cell below, with no cell bar and no Edit gate on an upcoming service', async () => {
  mockMedia({ touch: false });
  render(<Harness schedule={UPCOMING} initial={{ layout: 'bulk' }} />);
  expect(screen.queryByRole('button', { name: /Finish editing/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  const band = await openText('Main instrument, Fast Songs');
  fireEvent.keyDown(band, { key: 'Tab' });
  const screens = await waitFor(() => {
    const el = within(grid()!).getByRole('textbox', { name: 'LED / Live screens, Fast Songs' });
    expect(el).toHaveAttribute('contenteditable', 'true');
    return el;
  });
  fireEvent.keyDown(screens, { key: 'Enter' });
  await waitFor(() => expect(within(grid()!).getByRole('textbox', { name: 'LED / Live screens, MC1' }).closest('td')).toHaveAttribute('data-selected'));
  expect(within(grid()!).getByRole('textbox', { name: 'LED / Live screens, MC1' })).toHaveAttribute('aria-readonly', 'true');
  expect(bar()).toBeNull();
});
