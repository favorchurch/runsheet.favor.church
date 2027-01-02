/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { useContext } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { useBulkGridContext } from '@/v3/bulk/context';
import { EditorDraftContext } from '@/v3/editor/draftContext';
import { stored } from '../__fixtures__/cardsDraft';
import { isAppOutdated, resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { detailColumnKey, storedValue } from '@/v3/sync/overlay';
import { embedCellUrl } from '@/lib/richText';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type ServicePlan } from '@/lib/v3/plan/types';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, SERVICE_ROSTER_URL, fixtureActions, fixtureChanges, fixturePlan } from '../fixtures/data';
import { globalViewerTime } from '../globalTime';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';
import type { WorkspaceActions } from '../types';
import { StubGrid } from '@/v3/workspace/__fixtures__/stubGrid';

// Under a loaded machine a save, then its toast, can take past the 1 s default; Undo stays up for 10 s.
configure({ asyncUtilTimeout: 4000 });
jest.setTimeout(20_000);
jest.mock('@/v3/draft/ui/styles', () => ({}));

afterEach(() => {
  jest.restoreAllMocks();
});

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };

/** The delete toast's own Undo: the workspace bar has one too (issue 307). */
const queryToastUndo = () => screen.queryAllByRole('button', { name: 'Undo' }).find((button) => button.closest('.v3-toast')) ?? null;
const toastUndo = () => {
  const button = queryToastUndo();
  if (!button) throw new Error('No Undo on the toast.');
  return button;
};

function setup(props: Partial<ServiceWorkspaceProps> & { plan?: ServicePlan } = {}) {
  const plan = props.plan ?? fixturePlan({ canEdit: true });
  const actions = 'actions' in props ? props.actions : plan.canEdit ? spyActions(plan) : undefined;
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
  const draft = { identity: null, tabs: null, send };
  const utils = render(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} draft={draft} {...props} plan={plan} actions={actions} />);
  return { ...utils, plan, actions, send, draft };
}

/** Stands for the editor: its one button is the draft's Save. */
function SaveStub() {
  const draft = useContext(EditorDraftContext);
  return (
    <button type="button" onClick={() => void draft?.save()}>
      Save the draft
    </button>
  );
}

/** Stands for the grid over the Table's draft: how many rows it holds, and its Add activity. */
function DraftGrid({ count, add }: { count: number; add: () => void }) {
  const { draft } = useBulkGridContext();
  return (
    <StubGrid>
      <button type="button" onClick={add}>
        Grid of {draft?.rows.length ?? count}
      </button>
    </StubGrid>
  );
}

/** A row of the draft carries its tag in the title. */
const NEW_ROW = 'New activityDraft not saved';
const reorderBar = () => document.querySelector<HTMLElement>('.v3-wsbar[data-state="reorder"]')!;
const saveMoves = async () => {
  await act(async () => {
    fireEvent.click(within(reorderBar()).getByRole('button', { name: 'Save' }));
  });
};

function spyActions(plan: ServicePlan): WorkspaceActions {
  const base = fixtureActions(plan);
  return {
    addActivity: jest.fn(base.addActivity),
    moveActivity: jest.fn(base.moveActivity),
    duplicateActivity: jest.fn(base.duplicateActivity),
    deleteActivity: jest.fn(base.deleteActivity),
    restoreActivity: jest.fn(base.restoreActivity),
    refresh: jest.fn(),
  };
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const rowButton = (title: string) =>
  within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M \\d+ min ${title}`) });
const titles = () => Array.from(flow().querySelectorAll(':scope > li .v3-act-title')).map((el) => el.textContent);

async function openActivityMenu(title: string) {
  fireEvent.click(screen.getByRole('button', { name: `More actions for ${title}` }));
  return screen.getByRole('menu', { name: `More actions for ${title}` });
}

describe('read-only table for view-only people (#305)', () => {
  it('asks any grid it is given to render read-only for a viewer, and editable for an editor', () => {
    const renderBulk = jest.fn(() => <StubGrid />);
    const { unmount } = setup({ plan: fixturePlan({ canEdit: false }), layout: 'bulk', renderBulk, onLayoutChange: jest.fn() });
    expect(screen.getByText('grid')).toBeInTheDocument();
    expect(renderBulk).toHaveBeenLastCalledWith(expect.any(Array), expect.objectContaining({ readOnly: true }));
    unmount();
    renderBulk.mockClear();
    setup({ layout: 'bulk', renderBulk, onLayoutChange: jest.fn() });
    expect(renderBulk).toHaveBeenLastCalledWith(expect.any(Array), expect.objectContaining({ readOnly: false }));
  });
});

describe('timeline content', () => {
  it('shows a badge for a key typed after a dash while retaining its wording', () => {
    const plan = fixturePlan({ canEdit: true });
    const title = 'Made Up Song - Key C#';
    setup({ plan: { ...plan, activities: plan.activities.map((a, i) => i === 0 ? { ...a, title, titleText: title } : a) } });
    const heading = flow().querySelector('.v3-act-title')!;
    expect(heading).toHaveTextContent(title);
    const badge = heading.querySelector('.v3-act-key')!;
    expect(badge.querySelector('.v3-vh')?.textContent).toBe('- Key ');
    expect(Array.from(badge.childNodes).filter((node) => !(node instanceof HTMLElement && node.classList.contains('v3-vh'))).map((node) => node.textContent).join('')).toBe('C#');
  });
  it('shows start, duration, title, people and one line under each collapsed activity', () => {
    setup();
    const huddle = rowButton('Runsheet Huddle');
    expect(huddle).toHaveTextContent('8:00 AM');
    expect(huddle).toHaveTextContent('10 min');
    expect(huddle).toHaveTextContent('Mara Santos');
    expect(huddle).toHaveTextContent('Service Producer walks the full flow');
    expect(rowButton('Fast Songs')).toHaveTextContent('9:00 AM15 minFast SongsAna Lopez, Carlo MendozaMorning Mercies · Higher Than the Hills · Alive in Us');
    expect(screen.getByText('Planned end 10:46 AM')).toBeInTheDocument();
  });

  it('expands several activities at once with aria-expanded, showing songs and team notes', () => {
    setup();
    fireEvent.click(rowButton('Fast Songs'));
    fireEvent.click(rowButton('MC1'));
    expect(rowButton('Fast Songs')).toHaveAttribute('aria-expanded', 'true');
    expect(rowButton('MC1')).toHaveAttribute('aria-expanded', 'true');
    expect(rowButton('Doors Open')).toHaveAttribute('aria-expanded', 'false');
    const fast = rowButton('Fast Songs').closest('li')!;
    expect(within(fast).getByText('Original key G · 128 BPM')).toBeInTheDocument();
    expect(within(fast).getByText('Main instrument').closest('div')).toHaveTextContent('Electric guitar lead, full band');
    fireEvent.click(rowButton('Fast Songs'));
    expect(rowButton('Fast Songs')).toHaveAttribute('aria-expanded', 'false');
    expect(rowButton('MC1')).toHaveAttribute('aria-expanded', 'true');
  });

  it('marks changed activities in the row itself, so a screen reader reads them, with no strip above the rows', () => {
    setup({ changes: fixtureChanges() });
    expect(screen.queryByText(/since you last opened/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as seen' })).not.toBeInTheDocument();
    expect(rowButton('MC2')).toHaveAccessibleName(/Changed 29 min ago: Detail updated/);
    expect(rowButton('MC2')).toHaveTextContent('Changed 29 min ago: Detail updated');
    expect(rowButton('Ministry Time and Salvation Altar Call')).toHaveTextContent('Starts 10:29 AM, was 10:26 AM');
    const side = screen.getByRole('complementary', { name: 'Service context' });
    expect(within(side).getByRole('region', { name: 'Recent changes' })).toHaveTextContent('SermonDuration 42 min to 45 min · Paolo Reyes, 12 min ago');
  });
});

describe('planner controls', () => {
  it('renders no edit controls for viewers and volunteers', () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    fireEvent.click(rowButton('Fast Songs'));
    expect(screen.queryByRole('button', { name: /Add below|Add activity|^Edit$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /More actions for/ })).not.toBeInTheDocument();
    expect(rowButton('Fast Songs').closest('li')).toHaveTextContent('Electric guitar lead, full band');
  });

  it('renders no edit controls when the plan is editable but no actions are wired', () => {
    setup({ actions: undefined });
    fireEvent.click(rowButton('Fast Songs'));
    expect(screen.queryByRole('button', { name: 'Add below' })).not.toBeInTheDocument();
  });

  it('offers Edit only with an editor, plus Add below and Move up, Move down, Duplicate, Delete', async () => {
    const renderEditor = jest.fn((activity, close) => (
      <button type="button" onClick={close}>
        Close editor for {activity.titleText}
      </button>
    ));
    setup({ renderEditor });
    fireEvent.click(rowButton('Runsheet Huddle'));
    const menu = await openActivityMenu('Runsheet Huddle');
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Move up', 'Move down', 'Reorder activities', 'Add above', 'Duplicate', 'Delete']);
    expect(items[0]).toHaveAttribute('aria-disabled', 'true');
    expect(items[1]).not.toHaveAttribute('aria-disabled');
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Add below' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('complementary', { name: 'Edit activity' })).toHaveTextContent('Close editor for Runsheet Huddle');
    expect(screen.queryByRole('complementary', { name: 'Service context' })).not.toBeInTheDocument();
  });

  it('renders the activity menu outside the isolated timeline row and restores focus', async () => {
    setup();
    const row = rowButton('Runsheet Huddle');
    fireEvent.click(row);
    const trigger = screen.getByRole('button', { name: 'More actions for Runsheet Huddle' });
    const menu = await openActivityMenu('Runsheet Huddle');
    expect(row.closest('li')).not.toContainElement(menu);
    expect(menu).toHaveClass('v3-pop-viewport');
    expect(within(menu).getByRole('menuitem', { name: 'Move up' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'End' });
    expect(within(menu).getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('menu', { name: 'More actions for Runsheet Huddle' })).not.toBeInTheDocument();
    await openActivityMenu('Runsheet Huddle');
    const reopened = screen.getByRole('menu', { name: 'More actions for Runsheet Huddle' });
    fireEvent.keyDown(reopened, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Add below' })).toHaveFocus();
    await openActivityMenu('Runsheet Huddle');
    fireEvent.mouseDown(row);
    expect(screen.queryByRole('menu', { name: 'More actions for Runsheet Huddle' })).not.toBeInTheDocument();
  });

  it('hides Edit when there is no editor to open', () => {
    setup();
    fireEvent.click(rowButton('Runsheet Huddle'));
    expect(screen.getByRole('button', { name: 'Add below' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('disables Move down on the last activity', async () => {
    setup();
    fireEvent.click(rowButton('Wrap-up and Announcements'));
    const menu = await openActivityMenu('Wrap-up and Announcements');
    expect(within(menu).getByRole('menuitem', { name: 'Move down' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('moves an activity down in the draft, re-times the plan, and stores it only at Save', async () => {
    const { actions, send } = setup();
    fireEvent.click(rowButton('Runsheet Huddle'));
    fireEvent.click(within(await openActivityMenu('Runsheet Huddle')).getByRole('menuitem', { name: 'Move down' }));
    expect(titles().slice(0, 2)).toEqual(['All-In Huddle', 'Runsheet Huddle']);
    expect(rowButton('All-In Huddle')).toHaveTextContent('8:00 AM');
    expect(rowButton('Runsheet Huddle')).toHaveTextContent('8:15 AM');
    expect(send).not.toHaveBeenCalled();
    await saveMoves();
    expect(send.mock.calls[0][0].moves).toHaveLength(1);
    expect(actions!.moveActivity).not.toHaveBeenCalled();
    expect(actions!.refresh).toHaveBeenCalled();
  });

  it('keeps the move and offers Try again when Save fails, and Cancel puts the row back', async () => {
    const { send, actions } = setup();
    send.mockImplementationOnce(async () => ({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }));
    fireEvent.click(rowButton('Runsheet Huddle'));
    fireEvent.click(within(await openActivityMenu('Runsheet Huddle')).getByRole('menuitem', { name: 'Move down' }));
    await saveMoves();
    expect(within(reorderBar()).getByRole('button', { name: 'Try again' })).toBeEnabled();
    fireEvent.click(within(reorderBar()).getByRole('button', { name: 'Cancel' }));
    expect(titles().slice(0, 2)).toEqual(['Runsheet Huddle', 'All-In Huddle']);
    expect(actions!.refresh).not.toHaveBeenCalled();
  });

  it('duplicates directly below as a draft row, sending nothing', async () => {
    const { actions, send } = setup();
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Duplicate' }));
    const mc1 = titles().indexOf('MC1');
    expect(titles()[mc1 + 1]).toBe('MC1Draft not saved');
    expect(actions!.duplicateActivity).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('adds a new activity below as a draft row, sending nothing', () => {
    const { actions, send } = setup();
    fireEvent.click(rowButton('Fast Songs'));
    fireEvent.click(within(rowButton('Fast Songs').closest('li')!).getByRole('button', { name: 'Add below' }));
    expect(titles()[titles().indexOf('Fast Songs') + 1]).toBe(NEW_ROW);
    expect(actions!.addActivity).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('adds a new activity above, after the one before it (#309)', async () => {
    const { actions } = setup();
    const before = titles();
    const above = before[before.indexOf('Fast Songs') - 1]!;
    fireEvent.click(rowButton('Fast Songs'));
    fireEvent.click(within(await openActivityMenu('Fast Songs')).getByRole('menuitem', { name: 'Add above' }));
    expect(titles()[titles().indexOf('Fast Songs') - 1]).toBe(NEW_ROW);
    expect(titles()[titles().indexOf(NEW_ROW) - 1]).toBe(above);
    expect(actions!.addActivity).not.toHaveBeenCalled();
  });

  it('adds above the first activity at the top (#309)', async () => {
    const { actions } = setup();
    fireEvent.click(rowButton('Runsheet Huddle'));
    fireEvent.click(within(await openActivityMenu('Runsheet Huddle')).getByRole('menuitem', { name: 'Add above' }));
    expect(titles()[0]).toBe(NEW_ROW);
    expect(actions!.addActivity).not.toHaveBeenCalled();
  });

  it('confirms a delete, then offers Undo that brings the activity back in place', async () => {
    const { actions } = setup();
    fireEvent.click(rowButton('Just A Minute'));
    fireEvent.click(within(await openActivityMenu('Just A Minute')).getByRole('menuitem', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this activity?' });
    expect(dialog).toHaveTextContent('Just A Minute, 1 min. Activities after it move 1 min earlier.');
    // Version history does not bring a deleted activity back (issue 484).
    expect(dialog).toHaveTextContent('You can bring it back with Undo while you’re on this page.');
    expect(dialog).not.toHaveTextContent(/version history/i);
    expect(actions!.deleteActivity).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(titles()).toContain('Just A Minute');

    fireEvent.click(within(await openActivityMenu('Just A Minute')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    await waitFor(() => expect(titles()).not.toContain('Just A Minute'));
    expect(actions!.deleteActivity).toHaveBeenCalledWith({ itemId: ACT.justAMinute, baseFields: expect.objectContaining({ ACTIVITYTITLE: 'Just A Minute', DURATION: '1' }) });
    expect(rowButton('Sermon')).toHaveTextContent('9:43 AM');
    expect(screen.getByText('"Just A Minute" deleted.')).toBeInTheDocument();
    expect(rowButton('Sermon')).toHaveFocus();

    fireEvent.click(toastUndo());
    await waitFor(() => expect(titles()).toContain('Just A Minute'));
    expect(actions!.restoreActivity).toHaveBeenCalledWith({ snapshot: expect.objectContaining({ afterItemId: ACT.mc2, position: 9 }), requestKey: expect.any(String) });
    expect(titles().indexOf('Just A Minute')).toBe(titles().indexOf('MC2') + 1);
    expect(rowButton('Sermon')).toHaveTextContent('9:44 AM');
  });

  it('keeps Undo when the last activity is deleted, and focuses Add activity', async () => {
    const full = fixturePlan({ canEdit: true });
    const plan = { ...full, activities: full.activities.slice(0, 1) };
    const { actions } = setup({ plan });
    fireEvent.click(rowButton('Runsheet Huddle'));
    fireEvent.click(within(await openActivityMenu('Runsheet Huddle')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    expect(await screen.findByText('No activities yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add activity' })).toHaveFocus();
    fireEvent.click(toastUndo());
    await waitFor(() => expect(titles()).toEqual(['Runsheet Huddle']));
    expect(actions!.restoreActivity).toHaveBeenCalledWith({ snapshot: expect.objectContaining({ afterItemId: null, position: 0 }), requestKey: expect.any(String) });
    expect(queryToastUndo()).toBeNull();
  });

  it('holds Undo while another change is saving instead of dropping it', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    setup({ plan, actions });
    fireEvent.click(rowButton('Just A Minute'));
    fireEvent.click(within(await openActivityMenu('Just A Minute')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    const undo = await waitFor(toastUndo);

    let release!: (value: Awaited<ReturnType<WorkspaceActions['deleteActivity']>>) => void;
    (actions.deleteActivity as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    await waitFor(() => expect(undo).toBeDisabled());
    fireEvent.click(undo);
    expect(actions.restoreActivity).not.toHaveBeenCalled();
    expect(screen.getByText('"Just A Minute" deleted.')).toBeInTheDocument();
    // Other planner controls wait too.
    const menu = await openActivityMenu('MC1');
    expect(within(menu).getByRole('menuitem', { name: 'Duplicate' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.keyDown(menu, { key: 'Escape' });

    await act(async () => release({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }));
    await waitFor(() => expect(undo).toBeEnabled());
    fireEvent.click(undo);
    await waitFor(() => expect(actions.restoreActivity).toHaveBeenCalledTimes(1));
  });

  it('keeps the activity and says so when Rock refuses the delete', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    (actions.deleteActivity as jest.Mock).mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    setup({ plan, actions });
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    expect(await screen.findByText('Could not delete "MC1". Failed to save changes to Rock.')).toBeInTheDocument();
    expect(titles()).toContain('MC1');
    expect(queryToastUndo()).toBeNull();
    expect(actions.refresh).not.toHaveBeenCalled();
  });

  it('keeps an activity someone else has changed since, says so and reads Rock again', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    const error = 'It was changed since, so it was left as it is. Check it and try again.';
    (actions.deleteActivity as jest.Mock).mockResolvedValueOnce({ status: 'failed', reason: 'conflict', error });
    setup({ plan, actions });
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    expect(await screen.findByText(`Could not delete "MC1". ${error}`)).toBeInTheDocument();
    expect(titles()).toContain('MC1');
    expect(queryToastUndo()).toBeNull();
    expect(actions.refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps Undo when bringing the activity back fails, so the planner can try again', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    (actions.restoreActivity as jest.Mock).mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    setup({ plan, actions });
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    fireEvent.click(await waitFor(toastUndo));
    expect(await screen.findByText('Could not bring back "MC1". Failed to save changes to Rock.')).toBeInTheDocument();
    expect(titles()).not.toContain('MC1');

    // Past the wait a Rock error puts on the next try.
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 11_000);
    fireEvent.click(toastUndo());
    await waitFor(() => expect(titles()).toContain('MC1'));
    expect(actions.restoreActivity).toHaveBeenCalledTimes(2);
    // The same key again, so Rock finishes whatever the refused call left behind.
    const [first, second] = (actions.restoreActivity as jest.Mock).mock.calls.map(([input]) => input.requestKey);
    expect(first).toEqual(expect.any(String));
    expect(second).toBe(first);
  });

  it('keeps Undo when another change fails while it is offered', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    setup({ plan, actions });
    fireEvent.click(rowButton('Just A Minute'));
    fireEvent.click(within(await openActivityMenu('Just A Minute')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    await waitFor(toastUndo);
    (actions.deleteActivity as jest.Mock).mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    expect(await screen.findByText('Could not delete "MC1". Failed to save changes to Rock.')).toBeInTheDocument();
    fireEvent.click(toastUndo());
    await waitFor(() => expect(titles()).toContain('Just A Minute'));
  });

  it('does not claim nothing changed when a write is cut off, and reloads from Rock', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    (actions.deleteActivity as jest.Mock).mockRejectedValueOnce(new Error('network'));
    setup({ plan, actions });
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    expect(await screen.findByText('Could not delete "MC1". It may not have saved. Reloading from Rock.')).toBeInTheDocument();
    expect(screen.queryByText(/Nothing was changed/)).not.toBeInTheDocument();
    expect(actions.refresh).toHaveBeenCalledTimes(1);
    expect(titles()).toContain('MC1');
  });

  it('says nothing was changed when the tab is older than the app, asks for a reload and does not refresh (issue 806)', async () => {
    resetAppUpdateForTests();
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    (actions.deleteActivity as jest.Mock).mockRejectedValueOnce(new UnrecognizedActionError('gone'));
    setup({ plan, actions });
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    expect(await screen.findByText('Could not delete "MC1". Nothing was changed. Reload the page first.')).toBeInTheDocument();
    expect(isAppOutdated()).toBe(true);
    expect(actions.refresh).not.toHaveBeenCalled();
    expect(titles()).toContain('MC1');
    resetAppUpdateForTests();
  });

  it('keeps Undo when bringing the activity back is cut off, and sends nothing more for a while', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    (actions.restoreActivity as jest.Mock).mockRejectedValueOnce(new Error('network'));
    setup({ plan, actions });
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    fireEvent.click(await waitFor(toastUndo));
    expect(await screen.findByText('Could not bring back "MC1". It could not be confirmed. Reloading from Rock.')).toBeInTheDocument();
    await waitFor(() => expect(toastUndo()).toBeEnabled());
    fireEvent.click(toastUndo());
    expect(await screen.findByText('Still checking whether "MC1" came back. Try Undo again in a few seconds.')).toBeInTheDocument();
    expect(actions.restoreActivity).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an added', 'New activity', 1, async () => void fireEvent.click(screen.getByRole('button', { name: 'Add activity' }))],
    [
      'a duplicated',
      'MC1',
      2,
      async () => {
        fireEvent.click(rowButton('MC1'));
        fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Duplicate' }));
      },
    ],
  ])('shows %s activity once when a reload already has it before Save answers', async (_name, title, shown, trigger) => {
    const plan = fixturePlan({ canEdit: true });
    const { rerender, send, draft, actions } = setup({ plan, renderEditor: () => <SaveStub /> });
    let answer: () => void = () => undefined;
    send.mockImplementationOnce((input) => new Promise((resolve) => (answer = () => resolve(stored(input)))));
    const before = titles().length;
    await trigger();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save the draft' }));
    });
    // What the Save made, as a reload reads it: the fixture Save names its first new row 500.
    const made = { ...plan.activities[0], id: 500, title, titleText: title };
    const reloaded = { ...plan, activities: [...plan.activities, made] };
    rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} draft={draft} plan={reloaded} actions={actions} renderEditor={() => <SaveStub />} />);
    await act(async () => answer());
    await waitFor(() => expect(actions!.refresh).toHaveBeenCalled());
    expect(titles()).toHaveLength(before + 1);
    expect(titles().filter((t) => t === title)).toHaveLength(shown);
    expect(titles().filter((t) => t?.endsWith('Draft not saved'))).toEqual([]);
    expect(actions!.addActivity).not.toHaveBeenCalled();
    expect(actions!.duplicateActivity).not.toHaveBeenCalled();
  });

  it('puts an undone activity back at its old position when the one before it is gone', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    (actions.deleteActivity as jest.Mock).mockImplementationOnce(({ itemId }: { itemId: number }) =>
      Promise.resolve({
        status: 'saved',
        itemId,
        restore: { title: '', durationMinutes: 0, songItemId: null, attributeValues: {}, afterItemId: 999, position: 2 },
        history: { recorded: false },
      }),
    );
    setup({ plan, actions });
    fireEvent.click(rowButton('Sermon'));
    fireEvent.click(within(await openActivityMenu('Sermon')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    fireEvent.click(await waitFor(toastUndo));
    await waitFor(() => expect(titles()[2]).toBe('Sermon'));
    expect(titles().filter((t) => t === 'Sermon')).toHaveLength(1);
  });

  it('replaces the rows from a reload but keeps expanded activities and the view', () => {
    const plan = fixturePlan({ canEdit: false });
    const { rerender } = setup({ plan });
    fireEvent.click(rowButton('Fast Songs'));
    fireEvent.click(screen.getByRole('button', { name: 'View: All' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Audio' }));
    const reloaded = { ...plan, activities: plan.activities.map((a) => (a.id === ACT.fastSongs ? { ...a, titleText: 'Opening Songs' } : a)) };
    rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} plan={reloaded} />);
    expect(rowButton('Opening Songs')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'View: Audio' })).toBeInTheDocument();
    // Open, so the view's note reads in full below rather than as a line on the row.
    const opening = rowButton('Opening Songs').closest('li')!;
    expect(rowButton('Opening Songs')).not.toHaveTextContent('Full band mix');
    expect(within(opening).getByText('Audio', { selector: 'dt' }).parentElement).toHaveClass('v3-ws-hit');
    expect(within(opening).getByText('Audio', { selector: 'dt' }).parentElement).toHaveTextContent('Full band mix');
  });

  it('renders URL-only detail and team note cells instead of treating them as empty', () => {
    const url = 'https://example.com/deck';
    const base = fixturePlan({ canEdit: false });
    const activity = {
      ...base.activities[0],
      detail: embedCellUrl('', url),
      teamNotes: [{ key: 'LED WALL', label: 'LED / Live Screens', value: embedCellUrl('', url) }],
    };
    setup({ plan: { ...base, activities: [activity] }, songs: {} });
    fireEvent.click(rowButton(activity.titleText));
    const item = rowButton(activity.titleText).closest('li')!;
    expect(within(item).queryByText('No details for this activity yet.')).not.toBeInTheDocument();
    expect(within(item).getAllByRole('link', { name: `Open reference: ${url}` })).toHaveLength(2);
  });

  it('populates fields on a new draft row before opening the editor', async () => {
    let capturedFields: Record<string, string> | undefined;
    let capturedNotes: { key: string; label: string; value: string }[] | undefined;
    let read: (key: string) => string = () => 'no editor';
    const renderEditor = jest.fn((activity) => {
      capturedFields = activity.fields;
      capturedNotes = activity.teamNotes;
      // As the editor reads a field it shows.
      read = (key) => storedValue(activity, key, detailColumnKey(fixturePlan({ canEdit: true }).columns));
      return <p>Editing {activity.titleText}</p>;
    });
    const { plan } = setup({ renderEditor });
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await waitFor(() => expect(screen.getByRole('complementary', { name: 'Edit activity' })).toHaveTextContent('Editing New activity'));
    expect(capturedFields?.[TITLE_FIELD_KEY]).toBe('New activity');
    expect(capturedFields?.[DURATION_FIELD_KEY]).toBe('5');
    // A draft row holds what was filled; everything else reads as empty.
    expect(read(SONG_FIELD_KEY)).toBe('');
    for (const col of plan.columns) {
      expect(read(col.key)).toBe('');
    }
    // The editor builds its team notes from teamNotes, so a new row must carry every note column.
    expect(capturedNotes).toEqual([
      { key: 'MAININSTRUMENT', label: 'Main instrument', value: '' },
      { key: 'LED WALL', label: 'LED / Live screens', value: '' },
      { key: 'OVERLAYBROADCAST', label: 'Overlay / Broadcast', value: '' },
      { key: 'LIGHTING', label: 'Lighting', value: '' },
      { key: 'AUDIO', label: 'Audio', value: '' },
    ]);
  });

  it('pauses the Undo auto-dismiss timer while a write is in flight and keeps retryable Undo on failed restore', async () => {
    jest.useFakeTimers();
    try {
      const plan = fixturePlan({ canEdit: true });
      const actions = spyActions(plan);
      let releaseRestore!: (value: Awaited<ReturnType<WorkspaceActions['restoreActivity']>>) => void;
      (actions.restoreActivity as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (releaseRestore = resolve)));
      setup({ plan, actions });

      fireEvent.click(rowButton('MC1'));
      fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Delete' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
      const undo = await waitFor(toastUndo);

      act(() => {
        jest.advanceTimersByTime(9_000);
      });
      // The delete's step of the history starts on the next tick, before any timer can run.
      await act(async () => {
        fireEvent.click(undo);
      });
      act(() => {
        jest.advanceTimersByTime(5_000);
      });
      expect(toastUndo()).toBeDisabled();

      await act(async () => releaseRestore({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }));
      expect(screen.getByText('Could not bring back "MC1". Failed to save changes to Rock.')).toBeInTheDocument();
      expect(toastUndo()).toBeEnabled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not move an activity a second time when a reload already has the move of the draft', async () => {
    const { rerender, plan, actions, draft } = setup();
    fireEvent.click(rowButton('Runsheet Huddle'));
    fireEvent.click(within(await openActivityMenu('Runsheet Huddle')).getByRole('menuitem', { name: 'Move down' }));

    const swapped = [plan.activities[1], plan.activities[0], ...plan.activities.slice(2)];
    rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} draft={draft} plan={{ ...plan, activities: swapped }} actions={actions} />);
    expect(titles().slice(0, 3)).toEqual(['All-In Huddle', 'Runsheet Huddle', 'All Teams Prep, Doors Open']);
  });

  it('closes the delete confirmation dialog when a reload removes that activity', () => {
    const plan = fixturePlan({ canEdit: true });
    const { rerender } = setup({ plan, initial: { confirmDelete: ACT.justAMinute } });
    expect(screen.getByRole('dialog', { name: 'Delete this activity?' })).toBeInTheDocument();
    const withoutItem = { ...plan, activities: plan.activities.filter((a) => a.id !== ACT.justAMinute) };
    rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} plan={withoutItem} />);
    expect(screen.queryByRole('dialog', { name: 'Delete this activity?' })).not.toBeInTheDocument();
  });

  it('opens straight to the delete confirmation when asked (M39)', () => {
    setup({ initial: { confirmDelete: ACT.justAMinute } });
    expect(screen.getByRole('dialog', { name: 'Delete this activity?' })).toBeInTheDocument();
  });
});

describe('team views', () => {
  function rect(top: number, height = 60) {
    return { top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  }

  it('mutes activities with nothing for the team, never hides or reorders, keeps expanded ones open', async () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    fireEvent.click(rowButton('Fast Songs'));
    const before = titles();
    const viewButton = screen.getByRole('button', { name: 'View: All' });
    fireEvent.click(viewButton);
    const menu = screen.getByRole('menu', { name: 'View: All' });
    expect(within(menu).getAllByRole('menuitemradio').map((o) => o.textContent)).toEqual(['All', 'Platform', 'Band', 'Screens', 'Broadcast', 'Lighting', 'Audio']);
    expect(menu).toHaveTextContent('Other teams stay in place, shown lighter.');
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Lighting' }));

    const button = screen.getByRole('button', { name: 'View: Lighting' });
    expect(button).toHaveFocus();
    expect(titles()).toEqual(before);
    expect(rowButton('Runsheet Huddle').closest('li')).toHaveClass('v3-act-quiet');
    expect(rowButton('Doors Open').closest('li')).not.toHaveClass('v3-act-quiet');
    expect(rowButton('Doors Open')).toHaveTextContent('Lighting: Warm wash, house 80%');
    expect(rowButton('Fast Songs')).toHaveAttribute('aria-expanded', 'true');
    const fast = rowButton('Fast Songs').closest('li')!;
    expect(within(fast).getByText('Lighting', { selector: 'dt' }).parentElement).toHaveClass('v3-ws-hit');
    expect(within(fast).getByText('Audio', { selector: 'dt' }).parentElement).toHaveClass('v3-ws-dim');
  });

  it('highlights legacy LEDLIVESCREENS notes in the Screens view', () => {
    const base = fixturePlan({ canEdit: false });
    const activities = base.activities.map((a) =>
      a.id === ACT.fastSongs
        ? { ...a, teamNotes: a.teamNotes.map((n) => (n.key === 'LED WALL' ? { ...n, key: 'LEDLIVESCREENS' } : n)) }
        : a,
    );
    setup({ plan: { ...base, activities } });
    fireEvent.click(rowButton('Fast Songs'));
    fireEvent.click(screen.getByRole('button', { name: 'View: All' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Screens' }));
    const fast = rowButton('Fast Songs').closest('li')!;
    expect(fast).not.toHaveClass('v3-act-quiet');
    expect(within(fast).getByText('LED / Live screens', { selector: 'dt' }).parentElement).toHaveClass('v3-ws-hit');
  });

  it('keeps the first visible activity where it was when the view changes', () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    const scrollBy = jest.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    const header = document.querySelector('header')!;
    jest.spyOn(header, 'getBoundingClientRect').mockReturnValue(rect(0, 60));
    // Fast Songs (index 5) sits at top=-40, bottom=20 (hidden behind the 60px sticky header);
    // MC1 (index 6) sits at top=24, bottom=84 (first row showing below the header).
    const lis = Array.from(flow().children) as HTMLElement[];
    let top = -360;
    lis.forEach((li) => {
      const at = top;
      jest.spyOn(li, 'getBoundingClientRect').mockImplementation(() => rect(at));
      top += 64;
    });
    const mc1 = rowButton('MC1').closest('li')!;
    const mc1Top = lis.indexOf(mc1) * 64 - 360;
    expect(mc1Top).toBe(24);
    // After the switch quiet rows are shorter, so MC1 sits 30px higher until scrolled back.
    fireEvent.click(screen.getByRole('button', { name: 'View: All' }));
    jest
      .spyOn(mc1, 'getBoundingClientRect')
      .mockImplementationOnce(() => rect(mc1Top))
      .mockImplementation(() => rect(mc1Top - 30));
    act(() => {
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'Broadcast' }));
    });
    expect(scrollBy).toHaveBeenCalledWith(0, -30);
  });
});

describe('key roles', () => {
  const side = () => screen.getByRole('complementary', { name: 'Service context' });

  it('shows Rock-linked roles with pickers for editors online', async () => {
    const onChangeRole = jest.fn();
    setup({ roleOptions: ROLE_OPTIONS, onChangeRole });
    const roles = within(side()).getByRole('region', { name: 'Key roles' });
    expect(roles).toHaveTextContent('Key roles 8 of 10 filled');
    expect(roles).toHaveTextContent('From Rock roster');
    fireEvent.click(within(roles).getByRole('button', { name: 'Security Lead: Unfilled. Change' }));
    const picker = screen.getByRole('dialog', { name: 'Security Lead' });
    expect(picker).toHaveTextContent('Each change saves to the Rock roster.');
    fireEvent.click(await within(picker).findByRole('button', { name: 'Liza Ramos' }));
    await waitFor(() => expect(onChangeRole).toHaveBeenCalledWith('Security Lead', 'Liza Ramos', [expect.objectContaining({ name: 'Liza Ramos' })]));
  });

  it('links "From Rock roster" and each role to Rock in a new tab', () => {
    setup({ roleOptions: ROLE_OPTIONS, onChangeRole: jest.fn() });
    const roles = within(side()).getByRole('region', { name: 'Key roles' });
    const all = within(roles).getByRole('link', { name: /^From Rock roster/ });
    expect(all).toHaveAttribute('href', SERVICE_ROSTER_URL);
    const director = within(roles).getByRole('link', { name: /^Service Director/ });
    expect(director).toHaveAttribute('href', 'https://rock.favor.church/GroupScheduler/19100?ScheduleIds=565&LocationIds=475');
    const worship = within(roles).getByRole('link', { name: /^Worship Leaders/ });
    expect(worship).toHaveAttribute('href', expect.stringContaining('/GroupScheduler/19095?'));
    for (const link of [all, director, worship]) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    }
  });

  it('shows no link for a role without a team, and keeps the role picker usable', () => {
    setup({ roleOptions: ROLE_OPTIONS, onChangeRole: jest.fn() });
    const roles = within(side()).getByRole('region', { name: 'Key roles' });
    expect(within(roles).queryByRole('link', { name: /^Security Lead/ })).not.toBeInTheDocument();
    expect(within(roles).getByText('Security Lead')).toBeInTheDocument();
    expect(within(roles).getByRole('button', { name: 'Security Lead: Unfilled. Change' })).toBeInTheDocument();
  });

  it('shows no Rock links when roles are not linked or the roster is unavailable', () => {
    for (const roles of ['not-linked', 'unavailable'] as const) {
      const { unmount } = setup({ plan: fixturePlan({ canEdit: true, roles }) });
      expect(within(side()).getByRole('region', { name: 'Key roles' }).querySelector('a')).toBeNull();
      unmount();
    }
  });

  it('keeps the links for people who can only view the runsheet', () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    expect(within(side()).getByRole('link', { name: /^From Rock roster/ })).toHaveAttribute('href', SERVICE_ROSTER_URL);
  });

  it('does not let roles change offline, and says why', () => {
    setup({ roleOptions: ROLE_OPTIONS, onChangeRole: jest.fn(), offline: true });
    const roles = within(side()).getByRole('region', { name: 'Key roles' });
    expect(within(roles).queryByRole('button')).not.toBeInTheDocument();
    expect(roles).toHaveTextContent('Roles cannot be changed offline. Rock has to confirm roster changes.');
    expect(screen.getAllByText('Offline')[0]).toBeInTheDocument();
  });

  it('shows last saved names and a warning when the Rock roster is unavailable, with no editing', () => {
    setup({ plan: fixturePlan({ canEdit: true, roles: 'unavailable' }), roleOptions: ROLE_OPTIONS, onChangeRole: jest.fn() });
    const roles = within(side()).getByRole('region', { name: 'Key roles' });
    expect(roles).toHaveTextContent('Rock roster unavailable');
    expect(roles).toHaveTextContent('The Rock roster could not be read. These names were last saved on the runsheet and may be out of date. Roles can be changed again when Rock responds.');
    expect(within(roles).queryByRole('button')).not.toBeInTheDocument();
    expect(roles).toHaveTextContent('Paolo Reyes');
  });

  it('explains names typed on the runsheet when roles are not linked', () => {
    setup({ plan: fixturePlan({ canEdit: false, roles: 'not-linked' }), campus: 'Brisbane' });
    const roles = within(side()).getByRole('region', { name: 'Key roles' });
    expect(roles).toHaveTextContent('Not linked to Rock');
    expect(roles).toHaveTextContent('Brisbane roles are not linked to the Rock roster yet.');
  });

  it('is a disclosure above the timeline below 1180, with aria-expanded', () => {
    setup();
    const disclosure = screen.getByRole('button', { name: /^Key roles/ });
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(disclosure).toHaveTextContent('Key roles8 of 10 filled');
    fireEvent.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    expect(disclosure.closest('.v3-ws-disc')).toHaveTextContent('Service Director');
  });
});

describe('key roles on a Global runsheet', () => {
  const side = () => screen.getByRole('complementary', { name: 'Service context' });
  const unlinked = () => fixturePlan({ canEdit: false, roles: 'not-linked' });

  /** The Timeline note starts with its sentence and names no campus. */
  function expectNoCampusNote(scope: HTMLElement) {
    const note = within(scope).getByText(/not linked to the Rock roster yet/);
    expect(note.textContent).toMatch(/^These roles are not linked to the Rock roster yet\. Names here are typed on the runsheet/);
  }

  /** Opens the Key roles disclosure (under 1180) and returns it. */
  function openDisclosure() {
    fireEvent.click(screen.getByRole('button', { name: /^Key roles/ }));
    return screen.getByRole('button', { name: /^Key roles/ }).closest('.v3-ws-disc') as HTMLElement;
  }

  it.each([
    ['Brisbane', 'BNE'],
    ['Manila', 'MNL'],
  ] as const)('names no campus in the Timeline note for a %s viewer, in the section and the disclosure', (_name, viewer) => {
    setup({ plan: unlinked(), globalTime: globalViewerTime('2026-12-13', 9 * 60, viewer) });
    expectNoCampusNote(within(side()).getByRole('region', { name: 'Key roles' }));
    expectNoCampusNote(openDisclosure());
  });

  it('keeps the campus in the Timeline note on a Brisbane runsheet, in the section and the disclosure', () => {
    setup({ plan: unlinked(), campus: 'Brisbane' });
    expect(within(side()).getByRole('region', { name: 'Key roles' })).toHaveTextContent('Brisbane roles are not linked to the Rock roster yet.');
    expect(openDisclosure()).toHaveTextContent('Brisbane roles are not linked to the Rock roster yet.');
  });
});

describe('preacher notes', () => {
  it('shows restricted notes to entitled people in the context column and as a disclosure', () => {
    setup();
    const notes = within(screen.getByRole('complementary', { name: 'Service context' })).getByRole('region', { name: 'Preacher notes' });
    expect(notes).toHaveTextContent('Preacher notes Restricted');
    const link = within(notes).getByRole('link', { name: 'Rooted-part-3-deep-water-notes.pdf' });
    expect(link).toHaveAttribute('href', '/api/runsheet-notes/file?channelId=2291&path=fixture%2Frooted-3.pdf&download=1');
    expect(screen.getByRole('button', { name: /^Preacher notes/ })).toHaveTextContent('1 file · Restricted');
  });

  it('lets an editor add and remove notes, and keeps both copies of the section in step', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, notes: [{ name: 'a.pdf', path: 'p/a' }, { name: 'b.pdf', path: 'p/b' }] }) });
    global.fetch = fetchMock as unknown as typeof fetch;
    setup();
    const notes = within(screen.getByRole('complementary', { name: 'Service context' })).getByRole('region', { name: 'Preacher notes' });
    expect(within(notes).getByRole('button', { name: 'Attach PDF' })).toBeEnabled();
    expect(within(notes).getByRole('button', { name: 'Remove Rooted-part-3-deep-water-notes.pdf' })).toBeInTheDocument();
    const file = new File([new Uint8Array(10)], 'b.pdf', { type: 'application/pdf' });
    fireEvent.change(within(notes).getByLabelText('Attach PDF', { selector: 'input' }), { target: { files: [file] } });
    await waitFor(() => expect(within(notes).getByRole('link', { name: 'b.pdf' })).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /^Preacher notes/ })).toHaveTextContent('2 files · Restricted');
  });

  it('gives no add or remove control while a running service is read-first', () => {
    const live = {
      phase: 'running',
      readFirst: true,
      clock: null,
      schedule: { dateKey: '2026-12-13', timeZone: 'Asia/Manila', campusName: 'Manila' },
    } as unknown as ServiceWorkspaceProps['live'];
    setup({ live });
    const notes = within(screen.getByRole('complementary', { name: 'Service context' })).getByRole('region', { name: 'Preacher notes' });
    expect(within(notes).getByRole('link', { name: 'Rooted-part-3-deep-water-notes.pdf' })).toBeInTheDocument();
    expect(within(notes).queryByRole('button', { name: 'Attach PDF' })).not.toBeInTheDocument();
    expect(within(notes).queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
  });

  it('leaves preacher notes out entirely for everyone else', () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    expect(screen.queryByText(/Preacher notes/)).not.toBeInTheDocument();
    expect(screen.queryByText('Restricted')).not.toBeInTheDocument();
  });
});

describe('header and states', () => {
  it('puts the service title in the one h1 and shows the save state', () => {
    setup({ savedAt: '9:46 AM' });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sunday Service · 9:00 AM');
    expect(screen.getByRole('link', { name: 'Back to Services' })).toHaveAttribute('href', '/services');
    expect(screen.getByText('Saved').closest('[role="status"]')).toHaveTextContent(/^Saved · 9:46 AM$/);
  });

  it('omits the trailing middot when time is set and sub is empty', () => {
    setup({ time: '11:30 PM', sub: '' });
    expect(document.querySelector('.v3-ws-sub')?.textContent).toBe('11:30 PM');
  });

  it('shows "Updated" to viewers', () => {
    setup({ plan: fixturePlan({ canEdit: false }), savedAt: '9:46 AM' });
    expect(screen.getByText('Updated 9:46 AM')).toBeInTheDocument();
  });

  it('shows the empty runsheet with Add activity for planners only', () => {
    const { actions } = setup({ plan: fixturePlan({ canEdit: true, empty: true }) });
    expect(screen.getByText('No activities yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    expect(titles()).toEqual([NEW_ROW]);
    expect(actions!.addActivity).not.toHaveBeenCalled();
  });

  it('adds at the end of the timeline after the last activity', () => {
    const { actions, plan } = setup();
    const last = plan.activities[plan.activities.length - 1];
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    expect(titles().slice(-2)).toEqual([last.titleText, NEW_ROW]);
    expect(actions!.addActivity).not.toHaveBeenCalled();
  });

  it('tells viewers an empty runsheet has no flow yet, with no Add activity', () => {
    setup({ plan: fixturePlan({ canEdit: false, empty: true }) });
    expect(screen.getByText('Nothing has been added to this runsheet yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
  });
});


// T12: change awareness props (flash, editing) and the reading position on a remote reload.
describe('change awareness (T12)', () => {
  const rowOf = (title: string) => rowButton(title).closest('li') as HTMLElement;

  it('never tints a row for someone else\'s change (14.9), whatever is in flash, and keeps the change dot', () => {
    setup({ changes: fixtureChanges(), flash: new Set([ACT.mc2]) });
    expect(flow().querySelector('.v3-flash')).toBeNull();
    expect(rowOf('MC2').querySelector('.v3-dot')).toBeInTheDocument();
  });

  it('shows who is editing an activity', () => {
    setup({ editing: { [ACT.slowSongs]: 'Hannah Lim' } });
    expect(rowButton('Slow Songs')).toHaveTextContent('Hannah Lim is editing');
    expect(rowButton('Fast Songs')).not.toHaveTextContent('is editing');
  });

  it('reports the activity open in the editor, and null once it closes', () => {
    const onEditingChange = jest.fn();
    const renderEditor = (_activity: unknown, close: () => void) => (
      <button type="button" onClick={close}>
        Close editor
      </button>
    );
    setup({ renderEditor, onEditingChange });
    expect(onEditingChange).toHaveBeenLastCalledWith(null);
    fireEvent.click(rowButton('MC2'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEditingChange).toHaveBeenLastCalledWith(ACT.mc2);
    fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
    expect(onEditingChange).toHaveBeenLastCalledWith(null);
  });

  it('announces no editing in bulk edit, where the editor is hidden', () => {
    const onEditingChange = jest.fn();
    const renderEditor = () => <p>Editor</p>;
    setup({ renderEditor, onEditingChange, initialEditingId: ACT.mc2, layout: 'bulk', renderBulk: () => <StubGrid><p>Grid</p></StubGrid> });
    expect(onEditingChange).toHaveBeenLastCalledWith(null);
    expect(onEditingChange).not.toHaveBeenCalledWith(ACT.mc2);
  });

  it('stops announcing an activity a reload removed', () => {
    const onEditingChange = jest.fn();
    const plan = fixturePlan({ canEdit: true });
    const props = { ...HEADING, songs: FIXTURE_SONGS, offline: false, renderEditor: () => <p>Editor</p>, onEditingChange, initialEditingId: ACT.mc2 };
    const { rerender } = render(<ServiceWorkspace {...props} plan={plan} />);
    expect(onEditingChange).toHaveBeenLastCalledWith(ACT.mc2);
    rerender(<ServiceWorkspace {...props} plan={{ ...plan, activities: plan.activities.filter((a) => a.id !== ACT.mc2) }} />);
    expect(onEditingChange).toHaveBeenLastCalledWith(null);
  });

  it('draws no strip of unseen changes above the bulk grid', () => {
    setup({ changes: fixtureChanges(), layout: 'bulk', renderBulk: () => <StubGrid><p>Grid</p></StubGrid> });
    expect(screen.getByText('Grid')).toBeInTheDocument();
    expect(screen.queryByText(/since you last opened/)).not.toBeInTheDocument();
  });

  describe('reading position', () => {
    const ROW = 100;
    beforeEach(() => {
      // Each activity is 100px tall; MC2 (index 8) starts at the top of the viewport.
      jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const rect = (top: number, height: number) =>
          ({ x: 0, y: top, top, left: 0, right: 800, width: 800, height, bottom: top + height, toJSON: () => ({}) }) as DOMRect;
        if (this.tagName !== 'LI' || !this.classList.contains('v3-act')) return rect(0, 0);
        const index = Array.from(this.parentElement?.children ?? []).indexOf(this);
        return rect((index - 8) * ROW, ROW);
      });
    });

    function reload(withAwareness: boolean) {
      const plan = fixturePlan({ canEdit: true });
      const scrollBy = jest.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
      const props = { ...HEADING, songs: FIXTURE_SONGS, offline: false, ...(withAwareness ? { flash: new Set<number>() } : {}) };
      const { rerender } = render(<ServiceWorkspace {...props} plan={plan} />);
      scrollBy.mockClear();
      const added = { ...plan.activities[0], id: 500, title: 'Prayer', titleText: 'Prayer' };
      rerender(<ServiceWorkspace {...props} plan={{ ...plan, activities: [added, ...plan.activities] }} />);
      return scrollBy;
    }

    it('keeps the activity being read in place when a remote reload adds rows above it', () => {
      const scrollBy = reload(true);
      expect(titles()[0]).toBe('Prayer');
      expect(scrollBy).toHaveBeenCalledWith(0, ROW);
    });

    it('leaves scrolling alone without change awareness', () => {
      const scrollBy = reload(false);
      expect(scrollBy).not.toHaveBeenCalled();
    });
  });
});
// end T12

// T11: editing props (sync, rowSync, layout, renderBulk, overlay, onRowsChange, initialEditingId).
describe('editing props', () => {
  it('lets the editing feature replace the planner save chip, while viewers keep Updated', () => {
    setup({ sync: <span className="v3-sync">1 not saved · Retry</span> });
    expect(document.querySelector('.v3-svc-tools')).toHaveTextContent('1 not saved · Retry');
    expect(document.querySelector('.v3-svc-tools')).not.toHaveTextContent('Saved');
  });

  it('keeps Updated for viewers even when a chip is passed', () => {
    setup({ plan: fixturePlan({ canEdit: false }), sync: <span>Saving</span>, savedAt: '9:46 AM' });
    expect(document.querySelector('.v3-svc-tools')).toHaveTextContent('Updated 9:46 AM');
    expect(document.querySelector('.v3-svc-tools')).not.toHaveTextContent('Saving');
  });

  it('marks rows with their save state', () => {
    setup({ rowSync: { [ACT.sermon]: 'notSaved', [ACT.mc2]: 'saving' } });
    expect(rowButton('Sermon')).toHaveTextContent('Not saved');
    expect(rowButton('MC2')).toHaveTextContent('Changed');
    expect(rowButton('Fast Songs')).not.toHaveTextContent(/Changed|Saving|Not saved/);
  });

  it('shows rows through the overlay and keeps structural changes working underneath', async () => {
    const overlay = (rows: ServicePlan['activities']) => rows.map((r) => (r.id === ACT.sermon ? { ...r, titleText: 'Message' } : r));
    const onRowsChange = jest.fn();
    setup({ overlay, onRowsChange });
    expect(rowButton('Message')).toBeInTheDocument();
    fireEvent.click(rowButton('Message'));
    fireEvent.click(within(await openActivityMenu('Message')).getByRole('menuitem', { name: 'Move up' }));
    await waitFor(() => expect(titles().indexOf('Message')).toBe(titles().indexOf('Just A Minute') - 1));
    expect(onRowsChange.mock.calls.at(-1)?.[0].map((r: { id: number }) => r.id)).toContain(ACT.sermon);
  });

  it('renders bulk edit under the same header in place of the timeline, with Add activity', () => {
    const renderBulk = jest.fn((rows: ServicePlan['activities'], controls: { addActivity: () => void; busy: boolean }) => (
      <DraftGrid count={rows.length} add={controls.addActivity} />
    ));
    const { actions, send } = setup({ layout: 'bulk', renderBulk });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sunday Service');
    expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Grid of 13' }));
    expect(screen.getByRole('button', { name: 'Grid of 14' })).toBeInTheDocument();
    expect(actions!.addActivity).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('seeds the first row when bulk edit adds an activity to an empty runsheet', () => {
    const renderBulk = (rows: ServicePlan['activities'], controls: { addActivity: () => void; busy: boolean }) => (
      <DraftGrid count={rows.length} add={controls.addActivity} />
    );
    const { actions } = setup({ plan: fixturePlan({ canEdit: true, empty: true }), layout: 'bulk', renderBulk });
    // Bulk edit stays in the grid on an empty runsheet; the timeline empty state is not shown.
    expect(screen.queryByText('No activities yet')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Grid of 0' }));
    expect(screen.getByRole('button', { name: 'Grid of 1' })).toBeInTheDocument();
    expect(actions!.addActivity).not.toHaveBeenCalled();
  });

  it('does not open the side editor for a row added from bulk edit, even after switching to the timeline', () => {
    const renderBulk = (rows: ServicePlan['activities'], controls: { addActivity: () => void; busy: boolean }) => (
      <DraftGrid count={rows.length} add={controls.addActivity} />
    );
    const renderEditor = (activity: ServicePlan['activities'][number]) => <p>Editing {activity.titleText}</p>;
    const { actions, plan, rerender, draft } = setup({ layout: 'bulk', renderBulk, renderEditor });
    fireEvent.click(screen.getByRole('button', { name: 'Grid of 13' }));
    expect(screen.getByRole('button', { name: 'Grid of 14' })).toBeInTheDocument();
    rerender(
      <ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} draft={draft} plan={plan} actions={actions} layout="timeline" renderBulk={renderBulk} renderEditor={renderEditor} />,
    );
    expect(titles().at(-1)).toBe(NEW_ROW);
    expect(screen.queryByRole('complementary', { name: 'Edit activity' })).not.toBeInTheDocument();
  });

  it('opens the editor on the given activity', () => {
    setup({ initialEditingId: ACT.sermon, renderEditor: (activity) => <p>Editing {activity.titleText}</p> });
    expect(screen.getByRole('complementary', { name: 'Edit activity' })).toHaveTextContent('Editing Sermon');
  });
});
