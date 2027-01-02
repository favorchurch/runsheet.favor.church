/**
 * @jest-environment jsdom
 */
/* Runsheet 255: section headings in the Table, over the real workspace and grid. Made-up rows. */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { barText, draftSend, Harness, notStored, pressSave, saveBar, storedChanges, type HarnessProps } from '@/v3/bulk/__fixtures__/harness';
import { openDraftDevice } from '@/v3/draft/device/store';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { WorkspaceActions } from '@/v3/workspace/types';
import { SECTION_ROW, sectionPlan, type SectionScene } from '../../fixtures/rows';

const SET_TIME_HINT = 'A section takes no minutes. Set its time in Section timing.';
const UNSAVED_HEADING_HINT = 'A new section takes people and notes after Save.';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/sections/sheet/styles', () => ({}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/20',
}));

beforeEach(() => {
  window.history.replaceState(null, '', '/services/20');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

const planOf = (scene: SectionScene, canEdit = true): ServicePlan => JSON.parse(JSON.stringify(sectionPlan(scene, { canEdit, startMinutes: 8 * 60 })));

/** Every structural action of the workspace, watched: the Table's section changes must ask for none. */
function watched(plan: ServicePlan) {
  const calls: string[] = [];
  const actions = Object.fromEntries(
    Object.entries(fixtureActions(plan)).map(([name, run]) => [
      name,
      (input: never) => {
        if (name !== 'refresh') calls.push(name);
        return (run as (value: never) => unknown)(input);
      },
    ]),
  ) as unknown as WorkspaceActions;
  return { actions, calls };
}

function open(scene: SectionScene = 'sections', props: Partial<HarnessProps> = {}) {
  const plan = props.plan ?? planOf(scene);
  const send = draftSend();
  const { actions, calls } = watched(plan);
  const view = render(<Harness plan={plan} send={send} actions={actions} {...props} />);
  return { plan, send, calls, view, actions };
}

const grid = () => screen.getByRole('table', { name: 'Table grid' });
const rows = () => [...document.querySelectorAll<HTMLElement>('.v3-bk-grid tbody tr[data-row]')];
const nameOf = (row: HTMLElement) => row.querySelector('textarea')!.value;
const names = () => rows().map(nameOf);
const row = (name: string) => rows().find((one) => nameOf(one) === name)!;
const headings = () => rows().filter((one) => one.classList.contains('v3-bk-sec')).map(nameOf);
/** Activity, Duration, People, then the text cells. */
const cell = (name: string, column: number) => row(name).children[column] as HTMLElement;
const title = (name: string) => cell(name, 0);
const duration = (name: string) => cell(name, 1);
const people = (name: string) => cell(name, 2);
const foot = () => document.querySelector<HTMLElement>('.v3-bk-foot')!;
const count = () => foot().querySelector('.v3-bk-end')!.textContent!;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const sheet = () => screen.queryByRole('dialog');
const done = () => act(async () => void fireEvent.click(within(sheet()!).getByRole('button', { name: 'Done' })));

function menu(name: string) {
  fireEvent.contextMenu(title(name));
  return screen.getByRole('group', { name: new RegExp('row actions for ' + name) });
}
const rowAction = (name: string, action: string) => fireEvent.click(within(menu(name)).getByRole('button', { name: action }));
/** The delete entry, and the answer to its question. */
function deleteRow(name: string, label: 'Delete row' | 'Delete section') {
  rowAction(name, label);
  fireEvent.click(within(sheet()!).getByRole('button', { name: label }));
}
const entries = (name: string) => [...menu(name).querySelectorAll('.v3-bk-mi')].map((button) => button.textContent);
function addRowChoice(choice: 'Activity' | 'Section') {
  press('Add row');
  fireEvent.click(screen.getByRole('menuitem', { name: choice }));
}
const select = (target: HTMLElement) => fireEvent.click(target);
const key = (target: HTMLElement, name: string, more: Record<string, boolean> = {}) => fireEvent.keyDown(target, { key: name, ...more });
function typeInCell(target: HTMLElement, value: string) {
  act(() => target.focus());
  key(target, 'F2');
  const box = target.querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input')!;
  fireEvent.change(box, { target: { value } });
  key(box, 'Enter');
}

const sent = (send: jest.Mock) => send.mock.calls.at(-1)![0] as SaveDraftInput;

describe('a section heading in the Table', () => {
  it('is a heading row with no start time and its set time in Duration', () => {
    open();
    expect(headings()).toEqual(['Pre-service', 'Fast Songs', 'Welcome', 'Slow Songs', 'Message']);
    expect(title('Fast Songs').querySelector('[data-start]')).toBeNull();
    expect(title('Angels Medley').querySelector('[data-start]')).not.toBeNull();
    expect(duration('Fast Songs')).toHaveTextContent(/^Ends 9:15 AM$/);
    expect(duration('Slow Songs')).toHaveTextContent(/^20 min$/);
    expect(duration('Pre-service')).toHaveTextContent(/^No set time$/);
    expect(duration('Fast Songs').querySelector('input')).toBeNull();
  });

  it.each([
    ['over', '3 min over'],
    ['free', '2 min free'],
  ] as const)('says "%s" under the set time to an editor, and not to a viewer', (scene, words) => {
    open(scene);
    expect(duration('Fast Songs')).toHaveTextContent('Ends 9:15 AM' + words);
    cleanup();
    open(scene, { plan: planOf(scene, false) });
    const viewer = screen.getByRole('table', { name: 'Runsheet table' });
    expect(viewer).toHaveTextContent('Ends 9:15 AM');
    expect(viewer).not.toHaveTextContent(words);
  });

  it('gives a viewer plain text: no button for the row, no menu, no sheet', () => {
    open('sections', { plan: planOf('sections', false) });
    const heading = [...screen.getByRole('table', { name: 'Runsheet table' }).querySelectorAll<HTMLElement>('tbody tr')].find((tr) => tr.textContent!.startsWith('Fast Songs'))!;
    expect(heading).toHaveClass('v3-bk-sec');
    // Its cells can be selected and copied (issue 671); nothing in them opens.
    expect(heading.querySelector('button, textarea, input')).toBeNull();
    fireEvent.doubleClick(heading.children[1]);
    fireEvent.contextMenu(heading.children[0]);
    expect(sheet()).toBeNull();
    expect(screen.queryByRole('group', { name: /row actions/ })).toBeNull();
  });

  it.each([
    ['an editor', true],
    ['a viewer', false],
  ])('is not counted as an activity, and the planned end is the plan, for %s', (_who, canEdit) => {
    // The last section is set to run past its last row: its set end is the runsheet's.
    const base = planOf('sections', canEdit);
    const last = [...base.activities].reverse().find((one) => one.section)!;
    const plan = { ...base, activities: base.activities.map((one) => (one.id === last.id ? { ...one, section: { kind: 'end' as const, minutes: 600 } } : one)) };
    open('sections', { plan });
    const activities = plan.activities.filter((one) => !one.section).length;
    expect(plan.activities.length).toBeGreaterThan(activities);
    // 8:00 AM and 600 minutes.
    expect(count()).toBe(activities + ' activities · Planned end 6:00 PM');
    expect(screen.getByRole('region', { name: new RegExp('^Table view. ' + activities + ' activities') })).toBeInTheDocument();
    expect(Boolean(screen.queryByRole('button', { name: 'Add row' }))).toBe(canEdit);
    expect(screen.queryByRole('button', { name: 'Add activity' })).toBeNull();
  });
});

describe('a heading takes no minutes', () => {
  it('keeps typing, Delete, Cut and Paste off its set time', async () => {
    open();
    const before = duration('Fast Songs').textContent;
    select(duration('Fast Songs'));
    for (const name of ['5', 'Delete', 'Backspace']) key(duration('Fast Songs'), name);
    key(duration('Fast Songs'), 'x', { ctrlKey: true });
    expect(duration('Fast Songs').querySelector('input')).toBeNull();
    // A duration copied from an activity is refused, with why.
    select(duration('Angels Medley'));
    key(duration('Angels Medley'), 'c', { ctrlKey: true });
    select(duration('Fast Songs'));
    await act(async () => void key(duration('Fast Songs'), 'v', { ctrlKey: true }));
    expect(within(duration('Fast Songs')).getByRole('alert')).toHaveTextContent(SET_TIME_HINT);
    expect(duration('Fast Songs').textContent).toContain(before!);
    expect(saveBar().getAttribute('data-tone')).toBe('none');
    expect(sheet()).toBeNull();
  });

  it('copies no minutes from a heading', async () => {
    open();
    select(duration('Fast Songs'));
    key(duration('Fast Songs'), 'c', { ctrlKey: true });
    select(duration('Angels Medley'));
    await act(async () => void key(duration('Angels Medley'), 'v', { ctrlKey: true }));
    expect(within(duration('Angels Medley')).getByRole('textbox')).toHaveValue('5');
    expect(saveBar().getAttribute('data-tone')).toBe('none');
  });

  it('is reached by Enter from the Duration above without opening the sheet', () => {
    open();
    const above = names()[names().indexOf('Fast Songs') - 1];
    typeInCell(duration(above), '4');
    expect(duration('Fast Songs')).toHaveAttribute('data-selected');
    expect(duration('Fast Songs')).not.toHaveAttribute('data-editing');
    expect(sheet()).toBeNull();
  });

  it('moves down on Enter once the section is deleted', () => {
    open();
    deleteRow('Fast Songs', 'Delete section');
    select(duration('Fast Songs'));
    key(duration('Fast Songs'), 'Enter');
    expect(sheet()).toBeNull();
    expect(duration('Angels Medley')).toHaveAttribute('data-selected');
  });

  it('is passed by Tab from the cell before without opening the sheet', () => {
    open();
    act(() => title('Fast Songs').focus());
    key(title('Fast Songs'), 'F2');
    const box = title('Fast Songs').querySelector('textarea')!;
    key(box, 'Tab');
    expect(duration('Fast Songs')).toHaveAttribute('data-selected');
    expect(duration('Fast Songs')).not.toHaveAttribute('data-editing');
    expect(sheet()).toBeNull();
  });
});

describe('Section timing in the Table', () => {
  it.each(['double-click', 'Enter', 'F2', 'a second tap'])('opens from the set time cell by %s', (how) => {
    open();
    select(duration('Fast Songs'));
    if (how === 'double-click') fireEvent.doubleClick(duration('Fast Songs'));
    else if (how === 'a second tap') select(duration('Fast Songs'));
    else key(duration('Fast Songs'), how);
    expect(sheet()).toHaveAccessibleName('Section timing');
    expect(within(sheet()!).getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  it('puts Done into the draft as one step, marks the cell, and sends nothing before Save', async () => {
    const { send, calls } = open();
    fireEvent.doubleClick(duration('Fast Songs'));
    fireEvent.change(within(sheet()!).getByLabelText('Ends at'), { target: { value: '09:20' } });
    await done();
    expect(sheet()).toBeNull();
    expect(duration('Fast Songs')).toHaveTextContent('Ends 9:20 AM5 min free');
    expect(duration('Fast Songs')).toHaveClass('v3-dm-changed');
    expect(barText()).toBe('1 change not saved');
    expect(send).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    press('Undo');
    expect(duration('Fast Songs')).toHaveTextContent(/^Ends 9:15 AM$/);
    expect(saveBar().getAttribute('data-tone')).toBe('none');
    press('Redo');
    await pressSave();
    expect(sent(send).groups).toEqual([{ groupId: expect.any(String), fields: [expect.objectContaining({ field: 'SECTION', baseValue: 'end:75', value: 'end:80' })] }]);
    expect(calls).toEqual([]);
  });

  it('leaves a deleted row out of the sheet', () => {
    open();
    deleteRow('The Joy', 'Delete row');
    fireEvent.doubleClick(duration('Fast Songs'));
    expect(sheet()).toHaveTextContent('Angels Medley');
    expect(sheet()).not.toHaveTextContent('The Joy');
  });

  it('does not apply a change to a row that a reload has taken away', async () => {
    const plan = planOf('before');
    const { view, send, actions } = open('before', { plan });
    rowAction('Fast Songs', 'Convert to section');
    const without = { ...plan, loadedAt: new Date(Date.parse(plan.loadedAt) + 60_000).toISOString(), activities: plan.activities.filter((one) => one.titleText !== 'The Joy') };
    await act(async () => view.rerender(<Harness plan={without} send={send} actions={actions} />));
    await done();
    expect(sheet()).toHaveTextContent('The runsheet changed. Close this and open it again.');
    expect(headings()).toEqual([]);
    expect(saveBar().getAttribute('data-tone')).toBe('none');
  });

  it('takes no change while a Save is on its way', async () => {
    open('sections', { send: jest.fn(() => new Promise<never>(() => undefined)) });
    typeInCell(duration('Angels Medley'), '6');
    await pressSave();
    expect(screen.getByRole('button', { name: 'Add row' })).toBeDisabled();
    fireEvent.doubleClick(duration('Fast Songs'));
    expect(sheet()).toBeNull();
  });

  it('works offline, where Save waits', async () => {
    const { send } = open('sections', { offline: true });
    fireEvent.doubleClick(duration('Fast Songs'));
    fireEvent.change(within(sheet()!).getByLabelText('Ends at'), { target: { value: '09:20' } });
    await done();
    expect(duration('Fast Songs')).toHaveTextContent('Ends 9:20 AM');
    expect(barText()).toContain('offline');
    expect(within(saveBar()).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(send).not.toHaveBeenCalled();
  });

  it('asks before a changed sheet is left', async () => {
    open();
    fireEvent.doubleClick(duration('Fast Songs'));
    fireEvent.change(within(sheet()!).getByLabelText('Ends at'), { target: { value: '09:20' } });
    await act(async () => {
      fireEvent.click(within(sheet()!).getByRole('button', { name: 'Cancel' }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByRole('button', { name: 'Keep editing' })).toBeInTheDocument();
    expect(duration('Fast Songs')).toHaveTextContent('Ends 9:15 AM');
  });
});

describe('the table menu', () => {
  it('offers Convert to section on an activity, and timing and Convert to activity on a heading', () => {
    open();
    expect(entries('Angels Medley')).toEqual(['Insert above', 'Insert below', 'Insert section above', 'Move up', 'Move down', 'Add song', 'Convert to section', 'Clear contents', 'Delete row']);
    fireEvent.keyDown(screen.getByRole('group', { name: /row actions/ }), { key: 'Escape' });
    expect(entries('Fast Songs')).toEqual(['Insert above', 'Insert below', 'Insert section above', 'Move up', 'Move down', 'Section timing', 'Convert to activity', 'Clear contents', 'Delete section']);
  });

  it('has no section entry where the runsheet holds no sections, and keeps Add activity', () => {
    const { send } = open('before', { plan: fixturePlan({ canEdit: true }) });
    expect(screen.queryByRole('button', { name: 'Add row' })).toBeNull();
    const first = names()[0];
    expect(entries(first)).toEqual(['Insert above', 'Insert below', 'Move up', 'Move down', 'Add song', 'Clear contents', 'Delete row']);
    fireEvent.keyDown(screen.getByRole('group', { name: /row actions/ }), { key: 'Escape' });
    const before = rows().length;
    press('Add activity');
    expect(rows()).toHaveLength(before + 1);
    expect(send).not.toHaveBeenCalled();
  });

  it('converts an activity through the sheet, as one change that Undo takes back whole', async () => {
    const { send, calls } = open('before');
    const before = names();
    rowAction('Fast Songs', 'Convert to section');
    expect(sheet()).toHaveAccessibleName('Convert to section');
    await done();
    expect(headings()).toEqual(['Fast Songs', 'After Fast Songs']);
    expect(within(row('After Fast Songs')).getByText('New')).toBeInTheDocument();
    expect(duration('Fast Songs')).toHaveClass('v3-dm-changed');
    // Fast Songs' 15 minutes, shared by its two songs.
    expect(within(duration('Angels Medley')).getByRole('textbox')).toHaveValue('8');
    expect(within(duration('The Joy')).getByRole('textbox')).toHaveValue('7');
    expect(barText()).toBe('1 change not saved');
    press('Undo');
    expect(headings()).toEqual([]);
    expect(names()).toEqual(before);
    expect(send).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('takes a set time off with Convert to activity, and marks the cell it showed in', async () => {
    const { send } = open();
    rowAction('Slow Songs', 'Convert to activity');
    expect(headings()).not.toContain('Slow Songs');
    expect(within(duration('Slow Songs')).getByRole('textbox')).toHaveValue('0');
    expect(duration('Slow Songs')).toHaveClass('v3-dm-changed');
    expect(barText()).toBe('1 change not saved');
    press('Undo');
    expect(duration('Slow Songs')).toHaveTextContent(/^20 min$/);
    press('Redo');
    await pressSave();
    expect(sent(send).groups).toEqual([{ groupId: expect.any(String), fields: [expect.objectContaining({ field: 'SECTION', value: '' })] }]);
  });

  it('strikes a deleted section through, with Restore', () => {
    open();
    deleteRow('Fast Songs', 'Delete section');
    expect(row('Fast Songs')).toHaveClass('v3-dm-deleted', 'v3-bk-sec');
    expect(within(row('Fast Songs')).getByText('Deleted')).toBeInTheDocument();
    fireEvent.click(within(row('Fast Songs')).getByRole('button', { name: 'Restore' }));
    expect(row('Fast Songs')).not.toHaveClass('v3-dm-deleted');
  });
});

describe('a new section', () => {
  it('goes above a row or at the end, marked New with its title open', () => {
    open();
    rowAction('MC1', 'Insert section above');
    expect(names().indexOf('New section')).toBe(names().indexOf('MC1') - 1);
    expect(title('New section')).toHaveAttribute('data-editing');
    expect(within(row('New section')).getByText('New')).toBeInTheDocument();
    press('Undo');
    expect(names()).not.toContain('New section');
    addRowChoice('Section');
    expect(names().at(-1)).toBe('New section');
    expect(barText()).toBe('1 change not saved');
  });

  it('takes its title and set time only, until it is saved', async () => {
    open();
    addRowChoice('Section');
    fireEvent.doubleClick(people('New section'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(people('New section')).not.toHaveAttribute('data-editing');
    select(people('Fast Songs'));
    key(people('Fast Songs'), 'c', { ctrlKey: true });
    select(people('New section'));
    await act(async () => void key(people('New section'), 'v', { ctrlKey: true }));
    expect(within(people('New section')).getByRole('alert')).toHaveTextContent(UNSAVED_HEADING_HINT);
    expect(within(menu('New section')).getByRole('button', { name: 'Convert to activity' })).toBeDisabled();
  });

  it('opens its sheet with the rows under it fixed', () => {
    open();
    rowAction('Angels Medley', 'Insert section above');
    fireEvent.doubleClick(duration('New section'));
    const boxes = [...sheet()!.querySelectorAll('input.v3-inp')];
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) expect(box).toBeDisabled();
  });

  it('is added by Activity as an activity, under the last row', () => {
    open();
    addRowChoice('Activity');
    expect(rows().at(-1)).not.toHaveClass('v3-bk-sec');
    expect(names().at(-1)).toBe('New activity');
  });
});

describe('one draft, one Save', () => {
  const change = async () => {
    typeInCell(duration('Angels Medley'), '6');
    rowAction('Angels Medley', 'Move down');
    addRowChoice('Activity');
    fireEvent.doubleClick(duration('Fast Songs'));
    fireEvent.change(within(sheet()!).getByLabelText('Ends at'), { target: { value: '09:20' } });
    await done();
    rowAction('MC1', 'Insert section above');
  };

  it('stores section changes with cells, rows and moves in one Save', async () => {
    const { send, calls } = open();
    await change();
    expect(barText()).toBe('5 changes not saved');
    expect(send).not.toHaveBeenCalled();
    await pressSave();
    expect(send).toHaveBeenCalledTimes(1);
    const input = sent(send);
    expect(input.fields).toHaveLength(1);
    expect(input.newRows).toHaveLength(1);
    expect(input.moves).toHaveLength(1);
    expect(input.groups).toHaveLength(2);
    expect(calls).toEqual([]);
    expect(barText()).toBe('Saved');
  });

  it('drops them all with Cancel', async () => {
    const { send } = open();
    const before = names();
    await change();
    fireEvent.click(within(saveBar()).getByRole('button', { name: 'Cancel' }));
    expect(names()).toEqual(before);
    expect(duration('Fast Songs')).toHaveTextContent(/^Ends 9:15 AM$/);
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps a section change that was not stored whole, shown as not saved', async () => {
    const send = notStored();
    open('before', { send });
    rowAction('Fast Songs', 'Convert to section');
    await done();
    await pressSave();
    expect(headings()).toEqual(['Fast Songs', 'After Fast Songs']);
    expect(within(title('Fast Songs')).getByText('Not saved')).toBeInTheDocument();
    expect(within(title('After Fast Songs')).getByText('Not saved')).toBeInTheDocument();
  });

  it('keeps the type of each row through moves across a heading, Undo and Redo', () => {
    open();
    const before = names();
    const sections = headings();
    rowAction('MC1', 'Move up');
    rowAction('Fast Songs', 'Move down');
    const moved = names();
    expect(moved.indexOf('MC1')).toBe(moved.indexOf('Welcome') - 1);
    expect(moved.indexOf('Fast Songs')).toBe(moved.indexOf('Angels Medley') + 1);
    expect([...headings()].sort()).toEqual([...sections].sort());
    press('Undo');
    press('Undo');
    expect(names()).toEqual(before);
    expect(headings()).toEqual(sections);
    press('Redo');
    press('Redo');
    expect(names()).toEqual(moved);
    expect([...headings()].sort()).toEqual([...sections].sort());
  });

  it('undoes a saved conversion with the first Undo: the row is an activity again', async () => {
    // As the server lists them: each cell of the group, in the order it was sent.
    const send = jest.fn(async (input: SaveDraftInput) => {
      const all = storedChanges(input) as Extract<SaveDraftResult, { items: unknown }>;
      const cells = input.groups.flatMap((group) =>
        group.fields.map((f) => ({ kind: 'field' as const, itemId: f.itemId as number, field: f.field, fieldKind: 'richText' as const, before: f.baseValue ?? '', after: f.value, title: '' })),
      );
      return { ...all, changes: [...all.changes, ...cells] };
    });
    open('before', { send });
    // A row with its own minutes and no songs under it, its next heading left out.
    rowAction('MC1', 'Convert to section');
    fireEvent.click(within(sheet()!).getByRole('checkbox'));
    await done();
    await pressSave();
    expect(headings()).toEqual(['MC1']);
    await act(async () => {
      press('Undo');
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(headings()).toEqual([]);
    expect(barText()).toBe('1 change not saved');
  });

  it('brings a draft with section changes back whole from the device', async () => {
    const device = await openDraftDevice(createFakeIndexedDb());
    const plan = planOf('before');
    const first = open('before', { plan, device });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    rowAction('Fast Songs', 'Convert to section');
    await done();
    addRowChoice('Section');
    const kept = names();
    const times = duration('Fast Songs').textContent;
    await waitFor(async () => expect((await device.load({ personId: 7, campus: 'Manila' }, plan.channelId))?.draft.edits.groups).toHaveLength(2));
    first.view.unmount();

    open('before', { plan, device });
    const answer = await screen.findByRole('button', { name: 'Continue' });
    // Nothing is changed before the person answers.
    expect(document.querySelector('[aria-label="Add row"]')).toBeDisabled();
    fireEvent.click(answer);
    await waitFor(() => expect(headings()).toEqual(['Fast Songs', 'After Fast Songs', 'New section']));
    expect(names()).toEqual(kept);
    expect(duration('Fast Songs').textContent).toBe(times);
    expect(barText()).toBe('2 changes not saved');
    expect(grid()).toBeInTheDocument();
  });
});

describe('deleting rows with headings among them (runsheet 756)', () => {
  const words = () => sheet()!.querySelector('.v3-sheet-b')!.textContent!;
  /** A block from one row's name to another's People, its menu and the delete entry. */
  function askRows(from: string, to: string, label: string) {
    act(() => title(from).focus());
    fireEvent.mouseDown(people(to), { shiftKey: true, button: 0 });
    fireEvent.contextMenu(people(to));
    press(label);
  }

  it('asks of one section by that name, and says the activities under it stay', () => {
    open();
    rowAction('Fast Songs', 'Delete section');
    expect(sheet()).toHaveAccessibleName('Delete this section?');
    expect(words()).toMatch(/^Fast Songs\. The activities under it stay\./);
    expect(within(sheet()!).getByRole('button', { name: 'Delete section' })).toHaveClass('v3-btn-danger');
  });

  it('speaks only of the activities under the section that are not deleted with it', () => {
    open();
    askRows('Fast Songs', 'Angels Medley', 'Delete 2 rows');
    expect(words()).toMatch(/^Fast Songs and Angels Medley\. The other activity under Fast Songs stays\./);
  });

  it('says nothing of staying when every activity under the section goes too', () => {
    open();
    askRows('Fast Songs', 'The Joy', 'Delete 3 rows');
    expect(words()).toMatch(/^Fast Songs, Angels Medley and The Joy\./);
    expect(words()).not.toMatch(/stays?\./);
  });

  it('says nothing of staying, nor counts them as moving, when the activities under it are deleted already', () => {
    open();
    deleteRow('Angels Medley', 'Delete row');
    deleteRow('The Joy', 'Delete row');
    rowAction('Fast Songs', 'Delete section');
    expect(words()).not.toMatch(/stays?\./);
    expect(words()).not.toMatch(/Angels Medley|The Joy/);
  });

  it('calls a row with no name as the grid does, also where it says what moves', () => {
    open();
    rowAction('Angels Medley', 'Insert below');
    const box = title('New activity').querySelector('textarea')!;
    fireEvent.change(box, { target: { value: '' } });
    key(box, 'Enter');
    rowAction('Angels Medley', 'Delete row');
    expect(words()).toMatch(/Untitled activity and what follows start 5 min earlier, /);
  });

  it('takes a stored section, an unsaved one and an activity in one step, and brings all back', async () => {
    const { send } = open();
    rowAction('MC1', 'Insert section above');
    const box = title('New section').querySelector('textarea')!;
    key(box, 'Enter');
    const before = names();
    askRows('Welcome', 'MC1', 'Delete 3 rows');
    expect(words()).toMatch(/^Welcome, New section and MC1\./);
    fireEvent.click(within(sheet()!).getByRole('button', { name: 'Delete 3 rows' }));
    expect(names()).toEqual(before.filter((name) => name !== 'New section'));
    expect(row('Welcome')).toHaveClass('v3-dm-deleted');
    expect(row('MC1')).toHaveClass('v3-dm-deleted');
    press('Undo');
    expect(names()).toEqual(before);
    expect(row('Welcome')).not.toHaveClass('v3-dm-deleted');
    expect(row('MC1')).not.toHaveClass('v3-dm-deleted');
    press('Redo');
    await pressSave();
    expect(sent(send).deletes.map((one) => one.itemId).sort()).toEqual([SECTION_ROW.welcome, ACT.mc1].sort());
    expect(sent(send).groups).toEqual([]);
    expect(sent(send).newRows).toEqual([]);
  });

  it('keeps Clear contents off a section set time', () => {
    open();
    fireEvent.contextMenu(duration('Fast Songs'));
    expect(screen.getByRole('button', { name: 'Clear contents' })).toBeDisabled();
  });
});
