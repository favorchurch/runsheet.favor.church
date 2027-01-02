/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import type { SectionTiming } from '@/lib/v3/plan/sections';
import { clearMedia, DURING, MANILA, mockMedia } from '@/v3/bulk/__fixtures__/harness';
import { fixturePrepClient, type FixturePrep } from '@/v3/prep/fixtures/client';
import { keepPrep, keptPrepKey, loadPrep } from '@/v3/prep/kept';
import { withStart } from '@/v3/prep/model';
import { bar, editor, field, openEditorOn, rowMenu, titles, type as typeInEditor, world } from '../../__fixtures__/cardsDraft';
import { EIGHT, NINE, Prepped, type PrepProps } from '../../__fixtures__/prepHarness';
import { isAppOutdated, resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { OVERLAY_KEY } from '@/v3/ui/overlayHistory';
import { globalViewerTime } from '../../globalTime';
import { retime } from '../../model';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

/* Issue 543, part D: the prep start in the workspace, over a made-up Rock. */

// Async waits get headroom for a loaded machine.
configure({ asyncUtilTimeout: 5000 });

const PERSON = 7;

function show({ answer, w = world(), start = EIGHT, ...props }: Partial<PrepProps> & { answer?: FixturePrep['answer']; start?: number } = {}) {
  const rock = fixturePrepClient({ start, event: props.event === undefined ? NINE : props.event, answer });
  const calls = { save: jest.spyOn(rock, 'save'), undo: jest.spyOn(rock, 'undo') };
  const view = render(<Prepped w={w} rock={rock} {...props} />);
  return { w, rock, ...calls, again: (more: Partial<PrepProps>) => view.rerender(<Prepped w={w} rock={rock} {...props} {...more} />) };
}

const tick = (ms = 40) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const firstTime = () => document.querySelector<HTMLElement>('.v3-act-start')?.textContent ?? '';
const emptyLine = () => document.querySelector<HTMLElement>('.v3-prep-empty')?.textContent ?? '';
const lineButton = () => document.querySelector<HTMLButtonElement>('.v3-prep-pencil, .v3-prep-pencil-tbl, .v3-prep-empty-b');
/** A closed sheet's step back over its history entry has landed. */
const stepped = () => waitFor(() => expect(window.history.state?.[OVERLAY_KEY]).toBeUndefined());
const openSheet = async () => {
  await stepped();
  fireEvent.click(lineButton()!);
  await tick();
};
const sheet = () => screen.getByRole('dialog', { name: 'Prep start time' });
const noSheet = () => expect(screen.queryByRole('dialog', { name: 'Prep start time' })).toBeNull();
const time = () => within(sheet()).getByLabelText(/^Prep starts/) as HTMLInputElement;
const typeTime = (value: string) => fireEvent.change(time(), { target: { value } });
const button = (name: string | RegExp, within_ = sheet()) => within(within_).getByRole('button', { name });
const click = async (el: HTMLElement) => {
  fireEvent.click(el);
  await tick();
};
const question = () => screen.getByRole('dialog', { name: 'Save the prep start?' });
const undoButton = () => within(bar()).getByRole('button', { name: 'Undo' });
const toast = () => [...document.querySelectorAll('.v3-toast')].map((one) => one.textContent).join(' ');
const toTable = () => fireEvent.click(screen.getByRole('button', { name: 'Table' }));
const tableStart = () => document.querySelector('.v3-bk-grid .tc-act-time')!.textContent;
const minutesBox = (name: string) => screen.getByRole('textbox', { name: `Duration, ${name}` });
const typeMinutes = (name: string, value: string) => {
  const cell = minutesBox(name).closest<HTMLElement>('td')!;
  act(() => cell.focus());
  fireEvent.keyDown(cell, { key: 'F2' });
  fireEvent.change(minutesBox(name), { target: { value } });
  fireEvent.keyDown(minutesBox(name), { key: 'Enter' });
};

beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
});
beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  mockMedia();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(async () => {
  cleanup();
  clearMedia();
  jest.restoreAllMocks();
  // The next test must not hear this one's step.
  await stepped();
  await tick(30);
});

describe('the prep pencil', () => {
  it('is a button for someone who may edit, and absent for a viewer or offline', () => {
    show();
    expect(document.querySelector('.v3-prep')).toBeNull();
    expect(lineButton()).toHaveAccessibleName('Change prep start, 8:00 AM');
    cleanup();
    show({ w: world({ canEdit: false }) });
    expect(lineButton()).toBeNull();
    cleanup();
    show({ offline: true });
    expect(lineButton()).toBeNull();
    cleanup();
    show({ event: null, dateKey: null });
    expect(lineButton()).toHaveAccessibleName('Change prep start, 8:00 AM');
  });

  it('is absent while a running service is read, and a button with Edit on', () => {
    const live = (readFirst: boolean) => ({ phase: 'running' as const, schedule: MANILA, clock: DURING, readFirst, editing: !readFirst, setEditing: () => undefined });
    const { again } = show({ live: live(true) });
    expect(lineButton()).toBeNull();
    again({ live: live(false) });
    fireEvent.click(lineButton()!);
    expect(sheet()).toHaveTextContent('This service is live. Everyone sees the new times when you save.');
  });

  it('shows the start time and pencil on an empty runsheet too', () => {
    const w = world();
    show({ w, from: { ...w.plan, activities: [] } });
    expect(emptyLine()).toContain('Prep starts 8:00 AM');
    expect(lineButton()).toHaveAccessibleName('Change prep start, 8:00 AM');
  });

  it('has one pencil at the first timed start in the Table, and hides it while changes wait', () => {
    show();
    toTable();
    expect(document.querySelectorAll('.v3-prep')).toHaveLength(0);
    expect(document.querySelectorAll('.v3-prep-pencil-tbl')).toHaveLength(1);
    typeMinutes('All-In Huddle', '20');
    expect(lineButton()).toBeNull();
  });

  it('is absent in Cards while moved rows wait for Save', async () => {
    show();
    rowMenu('MC1', 'Move down');
    await tick();
    expect(document.querySelector('[data-state="reorder"]')).not.toBeNull();
    expect(firstTime()).toContain('8:00 AM');
    expect(lineButton()).toBeNull();
  });

  it('asks the released question first over an editor with a change', async () => {
    show();
    openEditorOn('MC1');
    typeInEditor('Title', 'MC1 and welcome');
    fireEvent.click(lineButton()!);
    noSheet();
    expect(screen.getByRole('dialog', { name: /Save changes to MC1/ })).toBeInTheDocument();
    await click(screen.getByRole('button', { name: 'Discard' }));
    expect(sheet()).toBeInTheDocument();
    if (editor()) expect(field('Title')).toHaveValue('MC1');
    await click(button('Cancel'));
    noSheet();
  });
});

describe('before saving', () => {
  it('says how long prep is, how far all moves, what is on at the event and the new end', async () => {
    show();
    await openSheet();
    expect(button('Save')).toBeDisabled();
    expect(sheet()).toHaveTextContent('Stay where they are. Lengths stay the same.');
    typeTime('07:30');
    expect(sheet()).toHaveTextContent('Prep1 hr 30 min before 9:00 AM');
    expect(sheet()).toHaveTextContent('All move 30 min earlier. Lengths stay the same.');
    expect(sheet()).toHaveTextContent('At 9:00 AMSlow Songs');
    expect(sheet()).toHaveTextContent('Planned end10:16 AM');
    typeTime('09:30');
    expect(sheet()).toHaveTextContent('Prep starts before the service, 9:00 AM, or together with it.');
    expect(button('Save')).toBeDisabled();
    typeTime('09:00');
    expect(sheet()).toHaveTextContent('No prep time, together with the service');
    expect(button('Save')).toBeEnabled();
    typeTime('');
    expect(sheet()).toHaveTextContent('Enter a time.');
    expect(button('Save')).toBeDisabled();
  });
});

describe('a start set in the classic editor', () => {
  const EVENING = 20 * 60;
  const opened = async (start: number, event: number) => {
    const w = world();
    const made = show({ w, from: withStart(w.plan, start), start, event });
    await openSheet();
    return made;
  };

  it('more than 12 hours before the event opens with no error, and one that is still too early says the 12 hours', async () => {
    const { save } = await opened(7 * 60, EVENING);
    expect(time()).toHaveValue('07:00');
    expect(time()).not.toHaveAttribute('aria-invalid', 'true');
    expect(sheet()).not.toHaveTextContent('Prep can start');
    expect(sheet()).not.toHaveTextContent('or together with it');
    expect(sheet()).toHaveTextContent('Prep13 hr before 8:00 PM');
    expect(sheet()).toHaveTextContent('Stay where they are');
    expect(button('Save')).toBeDisabled();
    typeTime('07:30');
    expect(sheet()).toHaveTextContent('Prep can start at most 12 hours before the service, 8:00 PM.');
    expect(time()).toHaveAttribute('aria-invalid', 'true');
    expect(button('Save')).toBeDisabled();
    typeTime('20:30');
    expect(sheet()).toHaveTextContent('Prep starts before the service, 8:00 PM, or together with it.');
    typeTime('07:00');
    expect(sheet()).not.toHaveTextContent('Prep can start');
    typeTime('08:00');
    expect(sheet()).toHaveTextContent('All move 1 hr later');
    await click(button('Save'));
    expect(save).toHaveBeenCalledWith({ start: '08:00', baseValue: null });
    noSheet();
  });

  it('after the event opens with no error too', async () => {
    await opened(NINE + 30, NINE);
    expect(sheet()).not.toHaveTextContent('or together with it');
    expect(sheet()).toHaveTextContent('after the service start, 9:00 AM');
    expect(button('Save')).toBeDisabled();
  });
});

describe('a save', () => {
  it('moves every row, keeps lengths, order and set end times, and writes only the start', async () => {
    const w = world();
    const timing: SectionTiming = { kind: 'end', minutes: 30 };
    const rows = [{ ...w.plan.activities[0], id: 90, titleText: 'Opening', durationMinutes: 0, section: timing }, ...w.plan.activities];
    const from = { ...w.plan, sectionsEnabled: true as const, activities: retime(rows, EIGHT) };
    const { save } = show({ w, from });
    const order = titles();
    expect(document.querySelector('.v3-ws-list')).toHaveTextContent('8:30 AM');
    await openSheet();
    typeTime('07:30');
    await click(button('Save'));
    noSheet();
    expect(save).toHaveBeenCalledWith({ start: '07:30', baseValue: null });
    expect(w.requests()).toBe(0);
    expect(titles()).toEqual(order);
    expect(lineButton()).toHaveAccessibleName('Change prep start, 7:30 AM');
    expect(document.querySelector('.v3-ws-list')).toHaveTextContent('8:00 AM');
    expect(toast()).toContain('Prep starts 7:30 AM. Every activity moved 30 min earlier.');
  });

  it('is taken back by the message and by the shared Undo, and made again by Redo', async () => {
    const { rock } = show();
    await openSheet();
    typeTime('07:30');
    await click(button('Save'));
    await click(within(document.querySelector<HTMLElement>('.v3-toast')!).getByRole('button', { name: 'Undo' }));
    expect(rock.held()).toBeNull();
    expect(lineButton()).toHaveAccessibleName('Change prep start, 8:00 AM');
    await click(within(bar()).getByRole('button', { name: 'Redo' }));
    expect(rock.held()).toBe('7:30:00 AM');
    await click(undoButton());
    expect(rock.held()).toBeNull();
    expect(lineButton()).toHaveAccessibleName('Change prep start, 8:00 AM');
  });

  it('in the Table its step is stored at once, never passes waiting changes, and Cancel does not bring it back', async () => {
    const { rock, undo, w } = show();
    toTable();
    await openSheet();
    typeTime('07:30');
    await click(button('Save'));
    expect(tableStart()).toBe('7:30 AM');
    typeMinutes('All-In Huddle', '20');
    await click(undoButton());
    // The waiting change went, and prep stands.
    expect(minutesBox('All-In Huddle')).toHaveValue('15');
    expect(undo).not.toHaveBeenCalled();
    expect(rock.held()).toBe('7:30:00 AM');
    await click(undoButton());
    expect(rock.held()).toBeNull();
    expect(tableStart()).toBe('8:00 AM');
    expect(w.send).not.toHaveBeenCalled();
    expect(document.querySelector('.v3-dbar-msg')?.textContent ?? '').toBe('');
    // A draft let go gives back what was lent to it: prep was not.
    typeMinutes('All-In Huddle', '25');
    await click(within(document.querySelector<HTMLElement>('.v3-dbar')!).getByRole('button', { name: 'Cancel' }));
    // Cards' Undo is the shared one alone, and has nothing left.
    await click(screen.getByRole('button', { name: 'Cards' }));
    expect(undoButton()).toBeDisabled();
    expect(rock.held()).toBeNull();
  });

  it('that did not go in keeps the typed time and reads Try again', async () => {
    const { rock } = show({ answer: 'fail', personId: PERSON });
    await openSheet();
    typeTime('07:30');
    await click(button('Save'));
    expect(within(sheet()).getByRole('alert')).toHaveTextContent('Could not save the prep start. Nothing was changed. Try again.');
    expect(time()).toHaveValue('07:30');
    await click(button('Try again'));
    noSheet();
    expect(rock.held()).toBe('7:30:00 AM');
  });

  it('that could not be confirmed keeps the typed time, here and on the device, and Try again settles it', async () => {
    const { rock, w } = show({ answer: 'unsure', personId: PERSON });
    const key = keptPrepKey(PERSON, w.plan.channelId);
    await openSheet();
    typeTime('07:30');
    await click(button('Save'));
    expect(within(sheet()).getByRole('alert').textContent).toBe('The prep start may have been saved. Try again to check.');
    expect(time()).toHaveValue('07:30');
    expect(loadPrep(key)?.typed).toBe('07:30');
    await click(button('Try again'));
    noSheet();
    expect(rock.held()).toBe('7:30:00 AM');
    expect(loadPrep(key)).toBeNull();
    await click(undoButton());
    expect(rock.held()).toBeNull();
  });
});

it('a save Rock took and could not read back is never called not saved, and nor is its Undo', async () => {
  const { save, undo } = show();
  const unread = { status: 'failed' as const, reason: 'rock-error' as const, error: 'The prep start may have been saved. Reload to check.' };
  save.mockResolvedValueOnce(unread);
  await openSheet();
  typeTime('07:30');
  await click(button('Save'));
  expect(within(sheet()).getByRole('alert').textContent).toBe('The prep start may have been saved. Try again to check.');
  expect(time()).toHaveValue('07:30');
  await click(button('Try again'));
  noSheet();
  undo.mockResolvedValueOnce(unread);
  await click(undoButton());
  expect(toast()).toContain('The prep start may have changed. Reloading from Rock.');
  expect(toast()).not.toContain('Could not');
  // The step is still there to be pressed again.
  await click(undoButton());
  expect(firstTime()).toContain('8:00 AM');
});

it('a save and an Undo from a tab older than the app say nothing was changed and ask for a reload (issue 806)', async () => {
  const { save, undo, rock } = show();
  save.mockRejectedValueOnce(new UnrecognizedActionError('gone'));
  await openSheet();
  typeTime('07:30');
  await click(button('Save'));
  expect(within(sheet()).getByRole('alert').textContent).toBe('Could not save the prep start. Nothing was changed. Reload the page first.');
  expect(time()).toHaveValue('07:30');
  expect(isAppOutdated()).toBe(true);
  expect(within(sheet()).queryByRole('button', { name: 'Try again' })).toBeNull();
  resetAppUpdateForTests();
  await click(button('Save'));
  noSheet();
  undo.mockRejectedValueOnce(new UnrecognizedActionError('gone'));
  await click(undoButton());
  expect(toast()).toContain('Could not undo the prep start. Nothing was changed. Reload the page first.');
  expect(isAppOutdated()).toBe(true);
  resetAppUpdateForTests();
  // The step is still there.
  await click(undoButton());
  expect(rock.held()).toBeNull();
});

it('on a tab older than the app, a start that could not be read asks for a reload, not to try again (issue 806)', async () => {
  const { rock } = show();
  jest.spyOn(rock, 'read').mockRejectedValue(new UnrecognizedActionError('gone'));
  await openSheet();
  typeTime('07:30');
  await click(button('Save'));
  expect(within(sheet()).getByRole('alert').textContent).toContain('The runsheet could not be read. Reload the page first.');
  expect(within(sheet()).queryByRole('button', { name: 'Try again' })).toBeNull();
  resetAppUpdateForTests();
});

it('on a tab older than the app, a save or an Undo whose first try got no answer may have been stored (issue 806)', async () => {
  const { save, undo } = show();
  save.mockRejectedValueOnce(new Error('network')).mockRejectedValueOnce(new UnrecognizedActionError('gone'));
  await openSheet();
  typeTime('07:30');
  await click(button('Save'));
  await click(button('Try again'));
  expect(within(sheet()).getByRole('alert').textContent).toBe('The prep start may have been saved. Reload the page first.');
  resetAppUpdateForTests();
  await click(button('Save'));
  noSheet();
  undo.mockRejectedValueOnce(new Error('network')).mockRejectedValueOnce(new UnrecognizedActionError('gone'));
  await click(undoButton());
  await click(undoButton());
  expect(toast()).toContain('The prep start may have changed. Reload the page first.');
  resetAppUpdateForTests();
});

describe('leaving after a save that may be in Rock', () => {
  const unsure = async () => {
    const made = show({ answer: 'unsure' });
    await openSheet();
    typeTime('07:30');
    await click(button('Save'));
    return made;
  };

  it('the question does not say it is not stored', async () => {
    await unsure();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(question()).toHaveTextContent('The prep start may have been saved. Try again to check.');
    expect(question()).not.toHaveTextContent('not stored');
  });

  it('Cancel does not say it is discarded, and its Undo finds what Rock holds', async () => {
    await unsure();
    await click(button('Cancel'));
    expect(toast()).toContain('The prep start may have been saved');
    expect(toast()).not.toContain('discarded');
    await stepped();
    await click(within(document.querySelector<HTMLElement>('.v3-toast')!).getByRole('button', { name: 'Undo' }));
    expect(time()).toHaveValue('07:30');
    expect(within(sheet()).queryByRole('alert')).toBeNull();
    expect(sheet()).toHaveTextContent('Stay where they are');
    expect(firstTime()).toContain('7:30 AM');
  });
});

describe('what Rock holds as the sheet opens', () => {
  it('is taken over where nothing is typed', async () => {
    const { rock } = show();
    rock.someoneElse('7:45:00 AM');
    await openSheet();
    expect(time()).toHaveValue('07:45');
    expect(firstTime()).toContain('7:45 AM');
    expect(within(sheet()).queryByRole('alert')).toBeNull();
  });

  it('is asked about where a time is typed already, and nothing is sent', async () => {
    const { rock, save, w } = show({ personId: PERSON });
    rock.someoneElse('7:45:00 AM');
    fireEvent.click(lineButton()!);
    typeTime('07:30');
    await tick();
    expect(within(sheet()).getByRole('alert')).toHaveTextContent('Someone else saved 7:45 AM');
    expect(time()).toHaveValue('07:30');
    expect(loadPrep(keptPrepKey(PERSON, w.plan.channelId))?.typed).toBe('07:30');
    expect(button('Save')).toBeDisabled();
    expect(save).not.toHaveBeenCalled();
  });

  it('must be read before a save', async () => {
    const { rock, save } = show();
    const read = jest.spyOn(rock, 'read').mockResolvedValue({ status: 'failed', reason: 'rock-error', error: 'Could not read the prep start.' });
    await openSheet();
    typeTime('07:30');
    await click(button('Save'));
    expect(within(sheet()).getByRole('alert')).toHaveTextContent('Could not read the prep start.');
    expect(time()).toHaveValue('07:30');
    expect(save).not.toHaveBeenCalled();
    read.mockRestore();
    await click(button('Try again'));
    expect(rock.held()).toBe('7:30:00 AM');
  });
});

describe('a step of Undo Rock does not take', () => {
  const saved = async () => {
    const made = show();
    await openSheet();
    typeTime('07:30');
    await click(button('Save'));
    return made;
  };

  it('refused for good, it leaves the older step in reach', async () => {
    const made = await saved();
    await waitFor(noSheet);
    await openSheet();
    typeTime('07:15');
    await click(button('Save'));
    await waitFor(() => expect(made.rock.held()).toBe('7:15:00 AM'));
    await waitFor(noSheet);
    made.undo.mockResolvedValueOnce({ status: 'failed', reason: 'rejected', error: 'That prep start cannot be put back.' });
    made.rock.someoneElse('7:30:00 AM');
    await click(undoButton());
    await waitFor(() => expect(made.rock.held()).toBeNull());
    await waitFor(() => expect(undoButton()).toBeDisabled());
  });

  it('failed, it stays and says why', async () => {
    const { undo, rock } = await saved();
    undo.mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Rock is busy.' });
    await click(undoButton());
    expect(toast()).toContain('Could not undo the prep start. Rock is busy.');
    await click(undoButton());
    expect(rock.held()).toBeNull();
  });

  it('offline, it sends nothing and stays', async () => {
    const { undo, again } = await saved();
    again({ offline: true });
    await click(within(document.querySelector<HTMLElement>('.v3-toast')!).getByRole('button', { name: 'Undo' }));
    expect(undo).not.toHaveBeenCalled();
    expect(toast()).toContain('It needs a connection.');
    again({ offline: false });
    expect(undoButton()).toBeEnabled();
  });
});

it('a prep start moves the rows on screen, with what was stored since the plan was read', async () => {
  show();
  rowMenu('MC1', 'Move down');
  await tick();
  await click(within(document.querySelector<HTMLElement>('[data-state="reorder"]')!).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(document.querySelector('[data-state="reorder"]')).toBeNull());
  const order = titles();
  expect(order.indexOf('MC1')).toBeGreaterThan(order.indexOf('Slow Songs'));
  await openSheet();
  typeTime('07:30');
  await click(button('Save'));
  expect(titles()).toEqual(order);
  expect(firstTime()).toContain('7:30 AM');
});

it('a save that lands after the plan was read again still shows', async () => {
  const { again, w, save, rock } = show();
  let answer = () => undefined as void;
  save.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => (answer = resolve));
    rock.someoneElse('7:30:00 AM');
    return { status: 'saved', stored: '7:30:00 AM', startMinutes: 450, previous: null, history: { recorded: true } };
  });
  await openSheet();
  typeTime('07:30');
  await click(button('Save'));
  const onStart = jest.fn();
  again({ prep: { event: NINE, dateKey: '2026-12-13', client: rock, onStart }, plan: { ...w.plan, loadedAt: '2026-12-13T01:50:00.000Z' } });
  await act(async () => answer());
  await tick();
  expect(onStart).toHaveBeenCalledWith(450);
});

describe('someone else changed it meanwhile', () => {
  const clashed = async () => {
    const made = show({ answer: 'clash', personId: PERSON });
    await openSheet();
    typeTime('07:30');
    await click(button('Save'));
    expect(within(sheet()).getByRole('alert')).toHaveTextContent('Paolo Reyes saved 7:45 AM while this was open. Yours, 7:30 AM, is not saved.');
    expect(time()).toHaveValue('07:30');
    expect(button('Save')).toBeDisabled();
    expect(loadPrep(keptPrepKey(PERSON, made.w.plan.channelId))?.typed).toBe('07:30');
    return made;
  };

  it('Keep mine turns Save on again, over theirs', async () => {
    const { rock } = await clashed();
    await click(button('Keep mine'));
    expect(time()).toHaveValue('07:30');
    expect(sheet()).toHaveTextContent('All move 15 min earlier');
    expect(rock.held()).toBe('7:45:00 AM');
    await click(button('Save'));
    expect(rock.held()).toBe('7:30:00 AM');
    await click(undoButton());
    expect(rock.held()).toBe('7:45:00 AM');
  });

  it('Use Paolo’s takes theirs and stores nothing', async () => {
    const { rock, save } = await clashed();
    await click(button('Use Paolo’s'));
    noSheet();
    expect(firstTime()).toContain('7:45 AM');
    expect(rock.held()).toBe('7:45:00 AM');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a step of Undo does not write over it', async () => {
    const { rock } = show();
    await openSheet();
    typeTime('07:30');
    await click(button('Save'));
    rock.someoneElse('7:45:00 AM');
    await click(undoButton());
    expect(rock.held()).toBe('7:45:00 AM');
    expect(firstTime()).toContain('7:45 AM');
    expect(toast()).toContain('Skipped "Prep start": it was changed since.');
  });
});

describe('leaving with a typed time', () => {
  it.each([
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['X', () => fireEvent.click(button('Close'))],
    ['outside', () => fireEvent.click(document.querySelector('.v3-prep-sheet .v3-scrim')!)],
    ['Back', () => window.history.back()],
  ])('%s asks, with focus on Keep editing, and Keep editing keeps the time', async (_how, leave) => {
    show();
    await openSheet();
    typeTime('07:30');
    act(() => void leave());
    await waitFor(() => expect(question()).toHaveTextContent('7:30 AM is not stored yet, and nobody else sees it.'));
    expect(button('Keep editing', question())).toHaveFocus();
    await click(button('Keep editing', question()));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Save the prep start?' })).toBeNull());
    expect(time()).toHaveValue('07:30');
  });

  it('Discard drops it, and Save in the question stores it', async () => {
    const { rock } = show();
    await openSheet();
    typeTime('07:30');
    fireEvent.keyDown(document, { key: 'Escape' });
    await click(button('Discard', question()));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rock.held()).toBeNull();
    await openSheet();
    expect(time()).toHaveValue('08:00');
    typeTime('07:30');
    fireEvent.keyDown(document, { key: 'Escape' });
    await click(button('Save', question()));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rock.held()).toBe('7:30:00 AM');
  });

  it('a Save in the question that fails stays, with the time', async () => {
    show({ answer: 'fail' });
    await openSheet();
    typeTime('07:30');
    fireEvent.keyDown(document, { key: 'Escape' });
    await click(button('Save', question()));
    expect(screen.queryByRole('dialog', { name: 'Save the prep start?' })).toBeNull();
    expect(time()).toHaveValue('07:30');
    expect(button('Try again')).toBeEnabled();
  });

  it('Cancel closes at once and offers Undo for 10 seconds', async () => {
    show();
    await openSheet();
    typeTime('07:30');
    jest.useFakeTimers();
    try {
      fireEvent.click(button('Cancel'));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(toast()).toContain('Change to the prep start discarded');
      act(() => void jest.advanceTimersByTime(9_900));
      expect(toast()).toContain('Change to the prep start discarded');
      act(() => void jest.advanceTimersByTime(200));
      expect(toast()).not.toContain('discarded');
    } finally {
      jest.useRealTimers();
    }
  });

  it('Undo of a Cancel opens the sheet with the typed time', async () => {
    show();
    await openSheet();
    typeTime('07:30');
    await click(button('Cancel'));
    noSheet();
    await stepped();
    await click(within(document.querySelector<HTMLElement>('.v3-toast')!).getByRole('button', { name: 'Undo' }));
    expect(time()).toHaveValue('07:30');
    expect(button('Save')).toBeEnabled();
  });

  it('the offer of a cancelled time ends once Table changes wait for Save', async () => {
    show();
    toTable();
    await openSheet();
    typeTime('07:30');
    await click(button('Cancel'));
    expect(toast()).toContain('Change to the prep start discarded');
    // A cell opened before the sheet's step back has landed would cancel that step.
    await stepped();
    typeMinutes('All-In Huddle', '20');
    await tick();
    expect(toast()).not.toContain('prep start');
    noSheet();
  });

  it('an emptied box and a Cancel in another tab leave the kept time', async () => {
    const { w } = show({ personId: PERSON });
    const key = keptPrepKey(PERSON, w.plan.channelId);
    await openSheet();
    typeTime('07:30');
    typeTime('');
    expect(loadPrep(key)?.typed).toBe('07:30');
    await click(button('Cancel'));
    expect(loadPrep(key)).toBeNull();
    await openSheet();
    const other = { typed: '07:15', start: EIGHT, at: new Date().toISOString() };
    keepPrep(key, other);
    await click(button('Cancel'));
    expect(loadPrep(key)).toEqual(other);
  });

  it('Cancel with nothing typed says nothing', async () => {
    show();
    await openSheet();
    await click(button('Cancel'));
    noSheet();
    expect(toast()).toBe('');
  });

  it('closing the tab warns, and the time is offered again on the next visit', async () => {
    const { w } = show({ personId: PERSON });
    const key = keptPrepKey(PERSON, w.plan.channelId);
    const close = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    await openSheet();
    expect(close()).toBe(true);
    typeTime('07:30');
    expect(close()).toBe(false);
    expect(loadPrep(key)).toMatchObject({ typed: '07:30', start: EIGHT });
    cleanup();
    await stepped();
    expect(loadPrep(key)?.typed).toBe('07:30');

    show({ personId: PERSON });
    const found = await screen.findByRole('dialog', { name: 'Pick up your unsaved changes?' });
    expect(found).toHaveTextContent('1 change to the prep start');
    await click(button('Continue', found));
    expect(time()).toHaveValue('07:30');
    expect(button('Save')).toBeEnabled();
    await click(button('Cancel'));
    expect(loadPrep(key)).toBeNull();
  });

  it('a kept time over a start that moved since shows both', async () => {
    const w = world();
    keepPrep(keptPrepKey(PERSON, w.plan.channelId), { typed: '07:30', start: EIGHT - 30, at: new Date().toISOString() });
    show({ w, personId: PERSON });
    await click(button('Continue', await screen.findByRole('dialog', { name: 'Pick up your unsaved changes?' })));
    expect(within(sheet()).getByRole('alert')).toHaveTextContent('Someone else saved 8:00 AM');
    expect(button('Save')).toBeDisabled();
    await click(button('Keep mine'));
    expect(time()).toHaveValue('07:30');
    expect(button('Save')).toBeEnabled();
  });

  it('keeps the time and turns Save off while the connection is gone', async () => {
    const { again } = show();
    await openSheet();
    typeTime('07:30');
    again({ offline: true });
    expect(time()).toHaveValue('07:30');
    expect(button('Save')).toBeDisabled();
    expect(sheet()).toHaveTextContent('You are offline. Save needs a connection.');
    again({ offline: false });
    expect(time()).toHaveValue('07:30');
    expect(button('Save')).toBeEnabled();
  });
});

describe('a Global runsheet', () => {
  /** An event in Manila whose prep, or event, is on another date on the campus's clock. */
  it.each([
    // 10:30 PM and 9:30 PM in Manila: 12:30 AM the next day and 11:30 PM in Brisbane.
    ['BNE' as const, 22 * 60 + 30, 'Prep starts 11:30 PMon Wed 20 Jan, 1 hr before 12:30 AM', '23:30', '23:45', '21:45', '9:45 PM MNL'],
    // 11:30 PM and 10:30 PM in Manila: 12:30 AM the next day and 11:30 PM in Seoul.
    ['SEL' as const, 23 * 60 + 30, 'Prep starts 11:30 PMon Wed 20 Jan, 1 hr before 12:30 AM', '23:30', '00:15', '23:15', '11:15 PM MNL'],
  ])('%s types on its own clock and Manila’s is sent, across midnight', async (code, event, words, shown, typed, sent, manila) => {
    const w = world();
    const start = event - 60;
    const from = withStart(w.plan, start);
    const globalTime = globalViewerTime('2027-01-20', event, code);
    const { save, rock } = show({ w, from, start, event, dateKey: '2027-01-20', globalTime });
    expect(firstTime()).toContain('11:30 PM');
    expect(firstTime()).toContain('Wed 20 Jan');
    expect(lineButton()).toHaveAccessibleName('Change prep start, 11:30 PM');
    await openSheet();
    expect(time()).toHaveValue(shown);
    expect(within(sheet()).getByText(`Prep starts, ${code} time`)).toBeInTheDocument();
    typeTime(typed);
    expect(sheet()).toHaveTextContent(manila);
    expect(sheet()).toHaveTextContent(`All move ${code === 'BNE' ? '15' : '45'} min later`);
    await click(button('Save'));
    expect(save).toHaveBeenCalledWith({ start: sent, baseValue: null });
    expect(rock.held()).not.toBeNull();
    noSheet();
  });
});
