/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';
import { SHEET_SCENES } from '../fixtures';

/* The scenes of /dev/v3/S255-* for Add and convert draw what R1 names them for. */

jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/bulk/bulk.css', () => ({}));
jest.mock('@/v3/editor/editor.css', () => ({}));
jest.mock('@/v3/songs/key/key.css', () => ({}));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/sync/sync.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ prefetch: jest.fn(), push: jest.fn(), refresh: jest.fn() }) }));

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(async () => {
  cleanup();
  jest.restoreAllMocks();
  await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
});

async function show(id: string) {
  render(<R6Screen {...SHEET_SCENES[id]} />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
}
const dialog = () => screen.getByRole('dialog');
const said = () => dialog().querySelector('.v3-sec-sum')!.textContent;
const minutes = () => [...dialog().querySelectorAll<HTMLInputElement>('.v3-sec-rows input')].map((box) => box.value);
const pressed = () => within(dialog()).getByRole('group', { name: 'Section time' }).querySelector('[aria-pressed="true"]')!.textContent;

it.each([
  ['S255-row-menu', ['Add section above', 'Convert to section']],
  ['S255-heading-menu', ['Add section above', 'Section timing', 'Convert to activity']],
])('%s opens More with its section entries', async (id, entries) => {
  await show(id);
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(expect.arrayContaining(entries));
});

it.each([
  ['S255-convert', 'Convert to section', 'Ends at', ['8', '7'], 'Activities total 15 min. Later activities keep their times.'],
  ['S255-convert-example', 'Convert to section', 'Ends at', ['5', '10'], 'Activities total 15 min. Later activities keep their times.'],
  ['S255-convert-over', 'Convert to section', 'Ends at', ['10', '13'], '3 min over. Activities total 23 min. Later activities keep their times.'],
  ['S255-convert-none', 'Convert to section', 'No set time', ['10', '13'], 'Activities total 23 min. MC2 and what follows start 3 min later, 9:41 AM.'],
  ['S255-convert-plain', 'Convert to section', 'Ends at', [], '3 min free. Activities total 0 min. Later activities keep their times.'],
  ['S255-timing', 'Section timing', 'Ends at', ['5', '10'], 'Activities total 15 min. Later activities keep their times.'],
  ['S255-timing-length', 'Section timing', 'Length', ['10', '10'], 'Activities total 20 min. Later activities keep their times.'],
  ['S255-timing-none', 'Section timing', 'No set time', null, null],
  ['S255-timing-bad', 'Section timing', 'Ends at', ['5', '10'], ''],
])('%s: %s, %s', async (id, title, kind, rows, line) => {
  await show(id);
  expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();
  expect(pressed()).toBe(kind);
  // Condition 4: focus is on the selected option.
  expect(document.activeElement).toHaveTextContent(kind);
  if (rows) expect(minutes()).toEqual(rows);
  if (line !== null) expect(said()).toBe(line);
});

it('S255-convert-plain keeps the next heading ticked, at Slow Songs (condition 1)', async () => {
  await show('S255-convert-plain');
  expect(within(dialog()).getByRole('checkbox', { name: 'Start the next section at Slow Songs' })).toBeChecked();
});

it('S255-convert-long ends after every row listed, and an untyped end follows the box', async () => {
  await show('S255-convert-long');
  expect(dialog()).toHaveTextContent('11 activities, to the end of the runsheet');
  const box = () => within(dialog()).getByRole('checkbox');
  const end = () => within(dialog()).getByLabelText('Ends at', { selector: 'input' });
  const whole = 'Activities total 106 min. Later activities keep their times.';
  expect(box()).not.toBeChecked();
  expect(end()).toHaveValue('10:46');
  expect(said()).toBe(whole);
  expect(dialog()).toHaveTextContent('Fast Songs had 15 min. It is shared by the 2 activities with no time.');
  fireEvent.click(box());
  expect(end()).toHaveValue('09:15');
  fireEvent.click(box());
  expect(end()).toHaveValue('10:46');
  expect(said()).toBe(whole);
  // The box pressed and pressed back is no change: nothing to ask about.
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
  await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
  expect(screen.queryByRole('button', { name: 'Keep editing' })).toBeNull();
});

it('S255-timing-bad says what to enter and cannot save', async () => {
  await show('S255-timing-bad');
  expect(dialog()).toHaveTextContent('Enter a time after 9:00 AM.');
  expect(within(dialog()).getByRole('button', { name: 'Save' })).toBeDisabled();
});

it('S255-editor edits a section', async () => {
  await show('S255-editor');
  expect(screen.getByRole('heading', { level: 2, name: 'Edit section' })).toBeInTheDocument();
});

it('S255-delete asks about a section', async () => {
  await show('S255-delete');
  expect(screen.getByRole('dialog', { name: 'Delete this section?' })).toHaveTextContent('The activities under it stay.');
});
