/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { silentStepPending } from '@/v3/ui/overlayHistory';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { useState } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { SaveFieldResult, ServicePlan } from '@/lib/v3/plan/types';
import type { ApplySectionChangeResult, SectionChange } from '@/lib/v3/sections/change/types';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { sectionToStored } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY } from '@/lib/v3/plan/types';
import { sectionPlan, SECTION_ROW, type SectionScene } from '@/v3/sections/fixtures/rows';
import { isAppOutdated, resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { editor, expand, flow, press, rowMenu, rowOf, stored, titles, type } from '../../__fixtures__/cardsDraft';
import type { DraftHost } from '../../cardsDraft/useCardsDraft';
import { ACT, fixtureActions } from '../../fixtures/data';
import { retime } from '../../model';
import { ServiceWorkspace, type ServiceWorkspaceProps, type WorkspaceLayout } from '../../ServiceWorkspace';
import type { WorkspaceActions } from '../../types';

/* Runsheet 255: the section entries of Cards, what they send and when, and their Undo. Made-up rows. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const HISTORY = { recorded: false, reason: 'unchanged' } as const;
const SERVICES = { searchPeople: async () => [], searchSongs: async () => [] };
type Send = SectionChange & { requestKey: string };

/** What Rock answers a change with: its values stored, a new heading with its id, and how to take it back. */
function answer(input: Send, made = 900): ApplySectionChangeResult {
  const inverse: SectionChange = {
    fields: input.fields.map(({ itemId, field, baseValue, value }) => ({ itemId, field, baseValue: value, value: baseValue ?? '' })),
    ...(input.insert ? { remove: { itemId: made, title: input.insert.title, section: sectionToStored(input.insert.section) } } : {}),
    ...(input.remove ? { insert: { beforeItemId: ACT.mc1, title: 'After Fast Songs', section: { kind: 'none' } } } : {}),
  };
  return {
    status: 'saved',
    saved: input.fields.map(({ itemId, field, value }) => ({ itemId, field, value })),
    insertedItemId: input.insert ? made : null,
    inverse,
    history: HISTORY,
  };
}

function world(scene: SectionScene = 'sections', { sectionsEnabled = true, start = 8 * 60 }: { sectionsEnabled?: boolean; start?: number } = {}) {
  const read = JSON.parse(JSON.stringify(sectionPlan(scene, { canEdit: true, startMinutes: start }))) as ServicePlan;
  const plan: ServicePlan = sectionsEnabled ? read : { ...read, sectionsEnabled: undefined };
  // Every heading made is a new row with an id of its own.
  let nextId = 900;
  const applySection = jest.fn(async (input: Send): Promise<ApplySectionChangeResult> => answer(input, input.insert ? nextId++ : 0));
  const actions: WorkspaceActions = { ...fixtureActions(plan), applySectionChange: applySection };
  const writes = [
    jest.spyOn(actions, 'addActivity'),
    jest.spyOn(actions, 'moveActivity'),
    jest.spyOn(actions, 'duplicateActivity'),
    jest.spyOn(actions, 'deleteActivity'),
    jest.spyOn(actions, 'restoreActivity'),
  ];
  const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
  const host: DraftHost = { identity: null, send };
  return {
    plan,
    actions,
    applySection,
    fieldSave,
    send,
    host,
    deletes: writes[3],
    /** Every request that writes and has left the page. */
    requests: () => writes.reduce((total, spy) => total + spy.mock.calls.length, applySection.mock.calls.length + fieldSave.mock.calls.length + send.mock.calls.length),
  };
}
type World = ReturnType<typeof world>;

function Screen({ world: w, ...props }: Partial<ServiceWorkspaceProps> & { world: World }) {
  const [save] = useState(() => w.fieldSave);
  const [layout, setLayout] = useState<WorkspaceLayout>('timeline');
  const editing = useActivityEditing({ plan: w.plan, save, songs: {}, offline: props.offline ?? false, services: SERVICES });
  return (
    <ServiceWorkspace plan={w.plan} title="Sunday Service" sub="Sun 13 Dec · Manila" campus="Manila" actions={w.actions} offline={false} {...editing} draft={w.host} layout={layout} onLayoutChange={setLayout} {...props} />
  );
}

/** Waits, and also until a closed sheet's own step back has landed: opened before that, the next sheet cancels it. */
const settle = async () => {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  await waitFor(() => expect(silentStepPending()).toBe(false));
};
async function show(w: World, props: Partial<ServiceWorkspaceProps> = {}) {
  render(<Screen world={w} {...props} />);
  await settle();
}
const sheet = () => screen.queryByRole('dialog', { name: /Convert to section|Section timing/ });
const inSheet = () => within(sheet()!);
const pressSheet = async (name: string | RegExp) => {
  await act(async () => void fireEvent.click(inSheet().getByRole('button', { name })));
  await settle();
};
const menuItems = (title: string) => {
  expand(title);
  fireEvent.click(within(rowOf(title)).getByRole('button', { name: `More actions for ${title}` }));
  const names = screen.getAllByRole('menuitem').map((item) => item.textContent);
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  return names;
};
const isHeadingRow = (title: string) => rowOf(title).classList.contains('v3-sec');
const addRow = (kind: 'Activity' | 'Section') => {
  fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
  fireEvent.click(screen.getByRole('menuitem', { name: kind }));
};
const openMenu = async (title: string, item: string) => {
  rowMenu(title, item);
  await settle();
};
const barButton = (name: 'Undo' | 'Redo') => document.querySelector<HTMLButtonElement>(`.v3-wsbar-tools button[aria-label="${name}"], .v3-bk-grid button[aria-label="${name}"]`)!;
const toolbar = async (name: 'Undo' | 'Redo') => {
  await act(async () => void fireEvent.click(barButton(name)));
  await settle();
};
const toastUndo = async () => {
  await act(async () => void fireEvent.click(document.querySelector<HTMLElement>('.v3-ws-toast-act')!));
  await settle();
};
const saveEditor = async () => {
  await act(async () => void press('Save'));
  await settle();
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));
};
const labels = () => [...editor()!.querySelectorAll('.v3-lab > :first-child, .v3-ed-sub')].map((el) => el.textContent);
const sentChange = (w: World, call = -1) => w.applySection.mock.calls.at(call)![0];

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(async () => {
  cleanup();
  jest.restoreAllMocks();
  await act(() => new Promise((r) => setTimeout(r, 30)));
  await waitFor(() => expect(silentStepPending()).toBe(false));
});

describe('the entries', () => {
  it('show none of the section ones while the runsheet cannot hold sections, and the button stays', async () => {
    await show(world('before', { sectionsEnabled: false }));
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add row' })).toBeNull();
    expect(menuItems('MC1').join()).not.toMatch(/section|Section/);
  });

  it('are Add row, and More as the row is', async () => {
    await show(world());
    expect(screen.queryByRole('button', { name: 'Add activity' })).toBeNull();
    const activity = menuItems('MC1');
    expect(activity).toEqual(expect.arrayContaining(['Add section above', 'Convert to section']));
    expect(activity).not.toContain('Section timing');
    const heading = menuItems('Slow Songs');
    expect(heading).toEqual(expect.arrayContaining(['Add section above', 'Section timing', 'Convert to activity']));
    expect(heading).not.toContain('Convert to section');
  });
});

describe('Add row > Activity', () => {
  it('still adds an activity', async () => {
    await show(world());
    addRow('Activity');
    await settle();
    expect(within(editor()!).getByRole('heading', { level: 2 })).toHaveTextContent('New activity');
    expect(labels()).toContain('Duration');
    expect(isHeadingRow('New activity')).toBe(false);
  });
});

describe('a stored heading in the editor', () => {
  it('shows the fields it holds, also once emptied, and no others', async () => {
    await show(world());
    expand('Fast Songs');
    fireEvent.click(within(rowOf('Fast Songs')).getByRole('button', { name: 'Edit' }));
    await settle();
    const shown = labels();
    expect(shown).toEqual(expect.arrayContaining(['Title', 'Timing', 'Team notes']));
    expect(shown).not.toContain('Duration');
    expect(shown).not.toContain('Songs');
    expect(within(editor()!).getByRole('button', { name: /^Ends 9:15 AM/ })).toBeInTheDocument();
  });
});

describe('a new section (M1)', () => {
  it('opens as a draft with Title and Timing alone, and Cancel leaves nothing', async () => {
    const w = world();
    await show(w);
    const before = titles();
    addRow('Section');
    await settle();
    expect(within(editor()!).getByRole('heading', { level: 2 })).toHaveTextContent('New section');
    expect(labels()).toEqual(['Title', 'Timing']);
    expect(within(editor()!).getByRole('button', { name: 'No set time' })).toBeInTheDocument();
    expect(titles()).toEqual([...before, expect.stringContaining('New section')]);
    await act(async () => void press('Cancel'));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));
    expect(titles()).toEqual(before);
    expect(w.requests()).toBe(0);
  });

  it('is made whole by one Save, above the row it was added from', async () => {
    const w = world();
    await show(w);
    await openMenu('MC1', 'Add section above');
    type('Title', 'Welcome two');
    expect(w.requests()).toBe(0);
    await saveEditor();
    expect(w.requests()).toBe(1);
    expect(editor()).toBeNull();
    expect(isHeadingRow('Welcome two')).toBe(true);
    const input = w.send.mock.calls[0][0];
    expect(input.newRows).toEqual([]);
    expect(input.fields).toEqual([]);
    expect(input.groups).toEqual([{ groupId: expect.any(String), fields: [], insert: expect.objectContaining({ title: 'Welcome two', section: { kind: 'none' }, beforeItemId: ACT.mc1 }) }]);
  });

  it('takes its set time from the sheet into the same Save, and leaves the rows\' minutes alone', async () => {
    const w = world();
    await show(w);
    await openMenu('Angels Medley', 'Add section above');
    fireEvent.click(within(editor()!).getByRole('button', { name: 'No set time' }));
    await settle();
    fireEvent.click(inSheet().getByRole('button', { name: 'Length' }));
    const minutes = [...sheet()!.querySelectorAll('.v3-sec-rows input')];
    expect(minutes.length).toBeGreaterThan(0);
    for (const box of minutes) expect(box).toBeDisabled();
    expect([...sheet()!.querySelectorAll('.v3-sheet-f button')].map((button) => button.textContent)).toEqual(['Cancel', 'Done']);
    const length = Number(inSheet().getByRole<HTMLInputElement>('textbox', { name: 'Length' }).value);
    fireEvent.click(inSheet().getByRole('button', { name: 'Increase length' }));
    await pressSheet('Done');
    expect(sheet()).toBeNull();
    expect(w.requests()).toBe(0);
    await saveEditor();
    expect(w.applySection).not.toHaveBeenCalled();
    expect(w.send.mock.calls[0][0].groups[0].insert?.section).toEqual({ kind: 'length', minutes: length + 1 });
    expect(w.send.mock.calls[0][0].fields).toEqual([]);
  });
});

describe('the sheet of an unsaved section', () => {
  it('opens without asking, whatever time the draft holds above the first heading', async () => {
    const w = world();
    // With no heading at the top, the first rows are above the first heading.
    const activities = w.plan.activities.filter((a) => a.id !== SECTION_ROW.preService);
    // One draft holding both, as the Table's can: a duration typed up there, and a new section at the end.
    w.host.onReady = ({ controller, openEditor }) => {
      controller.apply({ kind: 'set', id: activities[0].id, field: DURATION_FIELD_KEY, value: '12' });
      const { nextId } = controller.getSnapshot().draft;
      controller.apply({ kind: 'section', fields: [], insert: { beforeId: null, title: 'New section', section: { kind: 'none' } } });
      openEditor(nextId);
    };
    await show({ ...w, plan: { ...w.plan, activities } });
    fireEvent.click(within(editor()!).getByRole('button', { name: 'No set time' }));
    await settle();
    expect(screen.queryByRole('button', { name: 'Keep editing' })).toBeNull();
    expect(sheet()).not.toBeNull();
    expect(w.requests()).toBe(0);
  });
});

describe('a saved new section', () => {
  it('is one step of Undo and Redo, as a new activity is', async () => {
    const w = world();
    // As the server answers a Save that made a heading: its id, listed as made.
    w.send.mockImplementation(async (input) => ({ ...(stored(input) as Extract<SaveDraftResult, { items: unknown }>), changes: [{ kind: 'made', itemId: 600 }] }));
    await show(w);
    addRow('Section');
    await settle();
    await saveEditor();
    expect(titles()).toContain('New section');
    await toolbar('Undo');
    expect(w.deletes).toHaveBeenCalledWith({ itemId: 600, baseFields: expect.objectContaining({ ACTIVITYTITLE: 'New section', SECTION: 'none' }) });
    expect(titles()).not.toContain('New section');
    await toolbar('Redo');
    expect(titles()).toContain('New section');
    expect(isHeadingRow('New section')).toBe(true);
  });
});

describe('Undo of a new section', () => {
  it('leaves a heading whose set time someone else has changed since', async () => {
    const w = world();
    w.send.mockImplementation(async (input) => ({ ...(stored(input) as Extract<SaveDraftResult, { items: unknown }>), changes: [{ kind: 'made', itemId: 600 }] }));
    const screenOf = (plan: ServicePlan) => <Screen world={{ ...w, plan }} />;
    const view = render(screenOf(w.plan));
    await settle();
    addRow('Section');
    await settle();
    await saveEditor();
    const made = { ...w.plan.activities.find((a) => a.id === SECTION_ROW.message)!, id: 600, title: 'New section', titleText: 'New section' };
    // The plan reads it as saved, then with a colleague's set time.
    view.rerender(screenOf({ ...w.plan, activities: [...w.plan.activities, { ...made, section: { kind: 'none' as const } }] }));
    await settle();
    view.rerender(screenOf({ ...w.plan, activities: [...w.plan.activities, { ...made, section: { kind: 'length' as const, minutes: 9 } }] }));
    await settle();
    await toolbar('Undo');
    expect(w.deletes).not.toHaveBeenCalled();
    expect(titles()).toContain('New section');
  });
});

describe('Convert to section and Section timing (M2)', () => {
  it('send nothing until the sheet\'s Save, which stores one change with its Undo and Redo', async () => {
    const w = world('before');
    // An inverse the screen could not have worked out: the stored form of a duration, and one more cell.
    const given: SectionChange = {
      fields: [
        { itemId: ACT.fastSongs, field: 'SECTION', baseValue: 'end:75', value: '' },
        { itemId: ACT.fastSongs, field: 'DURATION', baseValue: '0', value: '15' },
        { itemId: SECTION_ROW.angelsMedley, field: 'DURATION', baseValue: '8', value: '0' },
        { itemId: SECTION_ROW.theJoy, field: 'DURATION', baseValue: '7', value: '0' },
        { itemId: ACT.mc1, field: 'DURATION', baseValue: '3', value: '3' },
      ],
      remove: { itemId: 900, title: 'After Fast Songs', section: 'none' },
    };
    w.applySection.mockImplementationOnce(async (input: Send) => ({ ...(answer(input) as Extract<ApplySectionChangeResult, { status: 'saved' }>), inverse: given }));
    await show(w);
    const rows = () => [...flow().querySelectorAll(':scope > li.v3-ws-item')].map((li) => [li.querySelector('.v3-act-title')!.textContent, li.querySelector('.v3-act-time')?.textContent]);
    const before = rows();
    await openMenu('Fast Songs', 'Convert to section');
    expect(w.requests()).toBe(0);
    await pressSheet('Convert to section');
    expect(sheet()).toBeNull();
    expect(w.applySection).toHaveBeenCalledTimes(1);
    expect(w.requests()).toBe(1);
    const first = sentChange(w);
    expect(first.requestKey).toEqual(expect.any(String));
    expect(first.insert).toMatchObject({ title: 'After Fast Songs', beforeItemId: ACT.mc1 });
    expect(isHeadingRow('Fast Songs')).toBe(true);
    expect(titles()).toContain('After Fast Songs');
    expect(screen.getByText('"Fast Songs" is now a section.')).toBeInTheDocument();

    await toastUndo();
    // The inverse goes back as it was given, under a new key.
    const second = sentChange(w);
    expect(second).toEqual({ ...given, requestKey: expect.any(String) });
    expect(second.requestKey).not.toBe(first.requestKey);
    expect(rows()).toEqual(before);

    await toolbar('Redo');
    expect(w.applySection).toHaveBeenCalledTimes(3);
    // Redo sends what the Undo's answer gave, whole.
    const undone = (await w.applySection.mock.results[1].value) as Extract<ApplySectionChangeResult, { status: 'saved' }>;
    expect(sentChange(w)).toEqual({ ...undone.inverse, requestKey: expect.any(String) });
    expect(isHeadingRow('Fast Songs')).toBe(true);
    await toolbar('Undo');
    expect(w.applySection).toHaveBeenCalledTimes(4);
    expect(isHeadingRow('Fast Songs')).toBe(false);
  });

  it('stores a timing change alone, and Cancel stores nothing', async () => {
    const w = world();
    await show(w);
    await openMenu('Slow Songs', 'Section timing');
    // Nothing changed: closes at once.
    fireEvent.click(inSheet().getByRole('button', { name: 'Cancel' }));
    expect(sheet()).toBeNull();
    await settle();

    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    fireEvent.click(inSheet().getByRole('button', { name: 'Cancel' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await settle();
    expect(sheet()).toBeNull();
    expect(w.requests()).toBe(0);

    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    await pressSheet('Save');
    expect(sentChange(w).fields).toEqual([expect.objectContaining({ itemId: SECTION_ROW.slowSongs, field: 'SECTION', value: 'none' })]);
    expect(screen.getByText('"Slow Songs" timing saved.')).toBeInTheDocument();
  });

  it('has Cancel before Save in its foot, both of them and the close button off while saving', async () => {
    const w = world();
    await show(w);
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    expect([...sheet()!.querySelectorAll('.v3-sheet-f button')].map((button) => button.textContent)).toEqual(['Cancel', 'Save']);
    w.applySection.mockImplementationOnce(() => new Promise(() => undefined));
    await pressSheet(/^Save$/);
    expect(inSheet().getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(inSheet().getByRole('button', { name: 'Close' })).toBeDisabled();
  });

  it.each([
    ['Ends at', 'Fast Songs'],
    ['Length', 'Slow Songs'],
    ['No set time', 'Message'],
  ])('opens with focus on the selected option, %s (condition 4)', async (option, title) => {
    await show(world());
    await openMenu(title, 'Section timing');
    expect(document.activeElement).toBe(inSheet().getByRole('button', { name: option }));
  });

  it.each([
    ['refused for now', async (): Promise<ApplySectionChangeResult> => ({ status: 'failed', reason: 'rock-error', error: 'Rock did not answer.' })],
    ['unanswered', async (): Promise<ApplySectionChangeResult> => Promise.reject(new Error('gone'))],
  ])('keeps the sheet after a Save that was %s, and Try again sends the same request', async (_what, fail) => {
    const w = world();
    await show(w);
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'Ends at' }));
    fireEvent.change(inSheet().getByLabelText('Ends at', { selector: 'input' }), { target: { value: '09:45' } });
    w.applySection.mockImplementationOnce(fail);
    await pressSheet('Save');
    expect(sheet()).not.toBeNull();
    expect(inSheet().getByRole('alert')).toBeInTheDocument();
    expect(inSheet().getByLabelText('Ends at', { selector: 'input' })).toHaveValue('09:45');
    await pressSheet('Try again');
    expect(sheet()).toBeNull();
    expect(sentChange(w, 1)).toEqual(sentChange(w, 0));
  });

  it('says nothing was changed after a Save from a tab older than the app, and asks for a reload (issue 806)', async () => {
    const w = world();
    await show(w);
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    w.applySection.mockImplementationOnce(async () => Promise.reject(new UnrecognizedActionError('gone')));
    await pressSheet('Save');
    expect(inSheet().getByText('Nothing was changed. Reload the page first.')).toBeInTheDocument();
    expect(isAppOutdated()).toBe(true);
    resetAppUpdateForTests();
  });

  it.each([
    ['no answer', async (): Promise<ApplySectionChangeResult> => Promise.reject(new Error('network'))],
    ['a Rock error', async (): Promise<ApplySectionChangeResult> => ({ status: 'failed', reason: 'rock-error', error: 'Rock did not answer.' })],
  ])('does not say nothing was changed on an older tab when the try before got %s (issue 806)', async (_what, first) => {
    const w = world();
    await show(w);
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    w.applySection.mockImplementationOnce(first).mockImplementationOnce(async () => Promise.reject(new UnrecognizedActionError('gone')));
    await pressSheet('Save');
    await pressSheet('Try again');
    expect(inSheet().getByText('An earlier try may have been saved. Reload the page first.')).toBeInTheDocument();
    expect(inSheet().queryByRole('button', { name: 'Try again' })).toBeNull();
    resetAppUpdateForTests();
  });

  it('still knows of an unanswered Save after the sheet was closed, opened again and refused for the sign-in (issue 806)', async () => {
    const w = world();
    await show(w);
    w.applySection
      .mockImplementationOnce(async () => Promise.reject(new Error('network')))
      .mockImplementationOnce(async () => ({ status: 'failed', reason: 'unauthorized', error: 'Sign in again.' }))
      .mockImplementationOnce(async () => Promise.reject(new UnrecognizedActionError('gone')));
    for (const last of [false, false, true]) {
      await openMenu('Slow Songs', 'Section timing');
      fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
      await pressSheet('Save');
      if (last) break;
      await pressSheet('Cancel');
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Discard/ })));
      await settle();
      expect(sheet()).toBeNull();
    }
    expect(inSheet().getByText('An earlier try may have been saved. Reload the page first.')).toBeInTheDocument();
    resetAppUpdateForTests();
  });

  it('keeps Try again on when the reload already shows the change that got no answer', async () => {
    const w = world();
    const screenOf = (plan: ServicePlan) => <Screen world={{ ...w, plan }} />;
    const view = render(screenOf(w.plan));
    await settle();
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    w.applySection.mockImplementationOnce(async () => Promise.reject(new Error('gone')));
    await pressSheet('Save');
    // It had landed: the reloaded plan holds it.
    view.rerender(screenOf({ ...w.plan, activities: w.plan.activities.map((a) => (a.id === SECTION_ROW.slowSongs ? { ...a, section: { kind: 'none' as const } } : a)) }));
    await settle();
    await pressSheet('Try again');
    expect(sheet()).toBeNull();
    expect(sentChange(w, 1)).toEqual(sentChange(w, 0));
  });

  it('sends a new request after a refusal and a change of mind', async () => {
    const w = world();
    await show(w);
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    w.applySection.mockImplementationOnce(async () => ({ status: 'failed', reason: 'rejected', error: 'No.' }));
    await pressSheet('Save');
    fireEvent.click(inSheet().getByRole('button', { name: 'Ends at' }));
    fireEvent.change(inSheet().getByLabelText('Ends at', { selector: 'input' }), { target: { value: '09:45' } });
    await pressSheet('Try again');
    expect(sentChange(w, 1).requestKey).not.toBe(sentChange(w, 0).requestKey);
    expect(sentChange(w, 1).fields[0].value).toBe('end:105');
  });

  it('cannot be saved offline', async () => {
    const w = world();
    await show(w, { offline: true });
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    expect(inSheet().getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.keyDown(document.body, { key: 's', ctrlKey: true });
    await settle();
    expect(w.requests()).toBe(0);
  });

  const editRow = async (title: string) => {
    expand(title);
    fireEvent.click(within(rowOf(title)).getByRole('button', { name: 'Edit' }));
    await settle();
  };
  const editorTitle = () => within(editor()!).getByRole('textbox', { name: 'Title' });

  it('never loses an open draft', async () => {
    const w = world();
    await show(w);
    await editRow('MC1');
    type('Title', 'MC1 and welcome');
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    await pressSheet('Save');
    expect(sheet()).toBeNull();
    expect(w.applySection).toHaveBeenCalledTimes(1);
    expect(editorTitle()).toHaveValue('MC1 and welcome');
    expect(w.send).not.toHaveBeenCalled();
  });

  it('saves the timing from a heading\'s own editor and keeps what was typed there', async () => {
    const w = world();
    await show(w);
    await editRow('Slow Songs');
    type('Title', 'Slow set');
    fireEvent.click(within(editor()!).getByRole('button', { name: /^20 min/ }));
    await settle();
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    await pressSheet('Save');
    expect(w.applySection).toHaveBeenCalledTimes(1);
    expect(editorTitle()).toHaveValue('Slow set');
    expect(within(editor()!).getByRole('button', { name: 'No set time' })).toBeInTheDocument();
    await saveEditor();
    const input = w.send.mock.calls[0][0];
    expect(input.fields.map((f) => f.field)).toEqual(['ACTIVITYTITLE']);
    expect(input.groups).toEqual([]);
  });

  it('discards the sheet alone: the draft under it is not asked about', async () => {
    const w = world();
    await show(w);
    await editRow('MC1');
    type('Title', 'MC1 and welcome');
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    fireEvent.click(inSheet().getByRole('button', { name: 'Close' }));
    await settle();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Discard' })));
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(editorTitle()).toHaveValue('MC1 and welcome');
    expect(w.requests()).toBe(0);
  });

  it('takes Ctrl+S for itself: the editor under it saves nothing', async () => {
    const w = world();
    await show(w);
    await editRow('MC1');
    type('Title', 'MC1 and welcome');
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    await act(async () => void fireEvent.keyDown(document.activeElement!, { key: 's', ctrlKey: true }));
    await settle();
    expect(w.applySection).toHaveBeenCalledTimes(1);
    expect(w.send).not.toHaveBeenCalled();
    expect(editorTitle()).toHaveValue('MC1 and welcome');
  });

  it('asks once the step that closed it has ended, not inside it', async () => {
    await show(world());
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    fireEvent.click(inSheet().getByRole('button', { name: 'Close' }));
    // A browser may run the overlay's Back before the guard's: a question open by then is taken as answered.
    expect(screen.queryByRole('button', { name: 'Keep editing' })).toBeNull();
    await settle();
    expect(screen.getByRole('button', { name: 'Keep editing' })).toBeInTheDocument();
  });

  it('keeps its question when Back is pressed over an open editor', async () => {
    const w = world();
    await show(w);
    await editRow('MC1');
    await openMenu('Slow Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'No set time' }));
    await act(async () => window.history.back());
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
    expect(screen.getByRole('button', { name: 'Keep editing' })).toBeInTheDocument();
    expect(sheet()).not.toBeNull();
    expect(editor()).not.toBeNull();
  });

  it('sends what was seen as the base, so a change made meanwhile is a conflict and not written over', async () => {
    const w = world();
    const screenOf = (plan: ServicePlan) => <Screen world={{ ...w, plan }} />;
    const view = render(screenOf(w.plan));
    await settle();
    await openMenu('Fast Songs', 'Section timing');
    // Someone else gives a song a new length and the heading a new end.
    view.rerender(
      screenOf({
        ...w.plan,
        activities: w.plan.activities.map((a) =>
          a.id === SECTION_ROW.theJoy ? { ...a, durationMinutes: 12 } : a.id === SECTION_ROW.fastSongs ? { ...a, section: { kind: 'end' as const, minutes: 90 } } : a,
        ),
      }),
    );
    await settle();
    fireEvent.change(inSheet().getByLabelText('Ends at', { selector: 'input' }), { target: { value: '09:45' } });
    w.applySection.mockImplementationOnce(async () => ({ status: 'conflict', itemId: SECTION_ROW.fastSongs, field: 'SECTION', theirs: 'end:90', by: null }) as ApplySectionChangeResult);
    await pressSheet('Save');
    expect(sentChange(w).fields).toEqual([{ itemId: SECTION_ROW.fastSongs, field: 'SECTION', baseValue: 'end:75', value: 'end:105' }]);
    expect(sheet()).toHaveTextContent('Someone else changed this since.');
    await pressSheet('Try again');
    expect(sentChange(w, 1)).toEqual(sentChange(w, 0));
  });

  it('asks to save or discard first where the draft holds a time it could write', async () => {
    const w = world();
    await show(w);
    await editRow('MC1');
    fireEvent.change(within(editor()!).getByLabelText('Duration', { selector: 'input' }), { target: { value: '7' } });
    await openMenu('MC1', 'Convert to section');
    expect(sheet()).toBeNull();
    expect(screen.getByRole('button', { name: 'Keep editing' })).toBeInTheDocument();
  });

  it('takes an end just past midnight from a late service whose rows do not run that far yet', async () => {
    const w = world('sections', { start: 23 * 60 });
    await show({ ...w, plan: { ...w.plan, activities: w.plan.activities.slice(0, 2) } });
    await openMenu('Pre-service', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'Ends at' }));
    fireEvent.change(inSheet().getByLabelText('Ends at', { selector: 'input' }), { target: { value: '00:15' } });
    await pressSheet('Save');
    expect(sentChange(w).fields).toEqual([expect.objectContaining({ field: 'SECTION', value: 'end:75' })]);
  });

  it('keeps the seconds of an end that was left as it opened', async () => {
    const w = world('before');
    const activities = retime(w.plan.activities.map((a) => (a.id === ACT.mc1 ? { ...a, durationMinutes: 197 / 60 } : a)), w.plan.serviceStartMinutes);
    await show({ ...w, plan: { ...w.plan, activities } });
    await openMenu('MC1', 'Convert to section');
    await pressSheet('Convert to section');
    expect(sentChange(w).fields[0].value).toMatch(/^end:78\.2/);
  });

  it('reads and shows times on a Global viewer\'s clock', async () => {
    const w = world();
    await show(w, { globalTime: { code: 'SEL', campusName: 'Seoul', shiftMinutes: 60, dayShift: 0 } });
    await openMenu('Fast Songs', 'Section timing');
    // 9:00 to 9:15 in Manila reads an hour later.
    expect(inSheet().getByLabelText('Ends at', { selector: 'input' })).toHaveValue('10:15');
    expect(sheet()!.querySelector('.v3-sec-name')).toHaveTextContent('10:00 AM');
    fireEvent.change(inSheet().getByLabelText('Ends at', { selector: 'input' }), { target: { value: '10:30' } });
    await pressSheet('Save');
    expect(sentChange(w).fields).toEqual([expect.objectContaining({ field: 'SECTION', value: 'end:90' })]);
    // The heading's editor reads the same clock.
    expand('Fast Songs');
    fireEvent.click(within(rowOf('Fast Songs')).getByRole('button', { name: 'Edit' }));
    await settle();
    expect(within(editor()!).getByRole('button', { name: /^Ends 10:30 AM/ })).toBeInTheDocument();
  });
});

describe('a step of Undo or Redo that does not go through', () => {
  const converted = async (w: World) => {
    await show(w);
    await openMenu('Fast Songs', 'Convert to section');
    await pressSheet('Convert to section');
  };

  it('keeps its request key until it is answered', async () => {
    const w = world('before');
    await converted(w);
    w.applySection.mockImplementationOnce(async () => Promise.reject(new Error('gone')));
    await toolbar('Undo');
    await toolbar('Undo');
    expect(sentChange(w, 2)).toEqual(sentChange(w, 1));
    expect(isHeadingRow('Fast Songs')).toBe(false);
  });

  it.each([
    ['a conflict', { status: 'conflict', itemId: ACT.fastSongs, field: 'SECTION', theirs: 'none', by: null }],
    ['a refusal', { status: 'failed', reason: 'rejected', error: 'This section has people, notes or a song now.' }],
    ['a row that is gone', { status: 'failed', reason: 'not-found', error: 'This activity was deleted.' }],
  ])('leaves the history after %s', async (_what, refused) => {
    const w = world('before');
    await converted(w);
    w.applySection.mockImplementationOnce(async () => refused as ApplySectionChangeResult);
    await toolbar('Undo');
    expect(isHeadingRow('Fast Songs')).toBe(true);
    expect(barButton('Undo')).toBeDisabled();
  });

  it('follows a heading made again under a new id', async () => {
    const w = world('before');
    await converted(w);
    await openMenu('After Fast Songs', 'Section timing');
    fireEvent.click(inSheet().getByRole('button', { name: 'Length' }));
    await pressSheet('Save');
    await toolbar('Undo');
    await toolbar('Undo');
    await toolbar('Redo');
    await toolbar('Redo');
    // The second heading made has id 901: the timing goes to it.
    expect(sentChange(w).fields).toEqual([expect.objectContaining({ itemId: 901, field: 'SECTION' })]);
  });

  it('does not write over a newer value from the Table', async () => {
    const w = world('before');
    const screenOf = (plan: ServicePlan) => <Screen world={{ ...w, plan }} />;
    const view = render(screenOf(w.plan));
    await settle();
    await openMenu('Fast Songs', 'Convert to section');
    await pressSheet('Convert to section');
    // Someone else changes a song after the convert.
    const after = w.plan.activities.map((a) =>
      a.id === ACT.fastSongs
        ? { ...a, durationMinutes: 0, section: { kind: 'end' as const, minutes: 75 } }
        : a.id === SECTION_ROW.angelsMedley
          ? { ...a, durationMinutes: 6 }
          : a.id === SECTION_ROW.theJoy
            ? { ...a, durationMinutes: 7 }
            : a,
    );
    const heading = { ...after.find((a) => a.id === ACT.fastSongs)!, id: 900, title: 'After Fast Songs', titleText: 'After Fast Songs', section: { kind: 'none' as const } };
    const at = after.findIndex((a) => a.id === ACT.mc1);
    view.rerender(screenOf({ ...w.plan, loadedAt: new Date(Date.parse(w.plan.loadedAt) + 60_000).toISOString(), activities: [...after.slice(0, at), heading, ...after.slice(at)] }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    await settle();
    await toolbar('Undo');
    expect(document.querySelector('.v3-dbar-msg')?.textContent ?? '').toBe('');
    expect(w.requests()).toBe(1);
  });
});

describe('Convert to activity (M3)', () => {
  it('is a draft in the editor: the row stays a section until Save', async () => {
    const w = world();
    await show(w);
    await openMenu('Slow Songs', 'Convert to activity');
    expect(within(editor()!).getByRole('heading', { level: 2 })).toHaveTextContent('Edit activity');
    expect(isHeadingRow('Slow Songs')).toBe(true);
    await act(async () => void press('Cancel'));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));
    expect(isHeadingRow('Slow Songs')).toBe(true);
    expect(w.requests()).toBe(0);
  });

  it('saves from the editor, and Undo stores the section again', async () => {
    const w = world();
    w.send.mockImplementation(async (input) => ({
      ...(stored(input) as Extract<SaveDraftResult, { items: unknown }>),
      changes: [{ kind: 'field', itemId: SECTION_ROW.slowSongs, field: 'SECTION', fieldKind: 'section', before: 'length:20', after: '', title: 'Slow Songs' }],
    }));
    await show(w);
    await openMenu('Slow Songs', 'Convert to activity');
    await saveEditor();
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(w.send.mock.calls[0][0].groups).toEqual([{ groupId: expect.any(String), fields: [expect.objectContaining({ itemId: SECTION_ROW.slowSongs, field: 'SECTION', value: '' })] }]);
    expect(isHeadingRow('Slow Songs')).toBe(false);
    await toolbar('Undo');
    expect(sentChange(w).fields).toEqual([{ itemId: SECTION_ROW.slowSongs, field: 'SECTION', baseValue: '', value: 'length:20' }]);
    expect(w.fieldSave).not.toHaveBeenCalled();
    expect(isHeadingRow('Slow Songs')).toBe(true);
  });
});

describe('deleting a heading', () => {
  it('says section, what stays and what moves, and offers Undo', async () => {
    const w = world('free');
    await show(w);
    await openMenu('Fast Songs', 'Delete');
    const dialog = screen.getByRole('dialog', { name: 'Delete this section?' });
    expect(dialog).toHaveTextContent('Fast Songs. The activities under it stay.');
    expect(dialog).toHaveTextContent(/and what follows start 2 min earlier/);
    await act(async () => void fireEvent.click(within(dialog).getByRole('button', { name: 'Delete section' })));
    await settle();
    expect(w.deletes).toHaveBeenCalledWith({ itemId: SECTION_ROW.fastSongs, baseFields: expect.objectContaining({ ACTIVITYTITLE: 'Fast Songs', SECTION: 'end:75' }) });
    expect(flow()).not.toHaveTextContent('Fast Songs');
    await toastUndo();
    expect(isHeadingRow('Fast Songs')).toBe(true);
  });
});
