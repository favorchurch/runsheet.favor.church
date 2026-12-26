/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { openDraftDevice } from '@/v3/draft/device/store';
import { DURATION_INVALID, TITLE_REQUIRED } from '@/v3/sync/values';
import { ACT } from '../../fixtures/data';
import { bar, editor, expand, field, flow, openEditorOn, PERSON, press, rowMenu, rowOf, Screen, stored, titles, type, world } from '../../__fixtures__/cardsDraft';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

/* Runsheet 542, Cards: a new activity and the editor. Nothing is sent before Save. */

const closed = () => waitFor(() => expect(editor()).toBeNull());
const found = () => screen.queryByRole('dialog', { name: 'Pick up your unsaved changes?' });
const question = (title: string) => screen.queryByRole('dialog', { name: `Save changes to ${title}?` });

beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
});
beforeEach(() => {
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(async () => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
  await act(() => new Promise((r) => setTimeout(r, 30)));
});

describe('a new activity is a draft row', () => {
  it('opens the editor on a row that is not sent, with Save ready and no "Changed" tags', () => {
    const w = world();
    render(<Screen world={w} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    expect(within(editor()!).getByRole('heading', { name: 'New activity' })).toBeInTheDocument();
    expect(within(editor()!).getByText('Draft. Others see it after you save.')).toBeInTheDocument();
    expect(within(editor()!).queryByText('Changed')).toBeNull();
    expect(within(editor()!).getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(within(editor()!).getByRole('button', { name: 'Add person' })).toBeInTheDocument();
    expect(within(editor()!).getByRole('button', { name: 'Add song' })).toBeInTheDocument();
    const row = rowOf('New activity');
    expect(row).toHaveClass('v3-dm-draft');
    expect(row).toHaveTextContent('Draft not saved');
    expect(screen.getByText('Draft not saved', { selector: '.v3-sync' })).toBeInTheDocument();
    expect(w.requests()).toBe(0);
  });

  it.each([
    ['Add below', () => (expand('MC2'), fireEvent.click(within(rowOf('MC2')).getByRole('button', { name: 'Add below' }))), 'New activity', 'MC2'],
    ['Add above', () => rowMenu('MC2', 'Add above'), 'New activity', 'Slow Songs'],
    ['Duplicate', () => rowMenu('MC2', 'Duplicate'), 'MC2', 'MC2'],
  ])('%s puts the draft row at its place', (_name, act_, title, above) => {
    const w = world();
    render(<Screen world={w} />);
    act_();
    const all = titles();
    const at = all.findIndex((text) => text?.endsWith('Draft not saved'));
    expect(all[at]).toBe(`${title}Draft not saved`);
    expect(all[at - 1]).toContain(above);
    expect(field('Title')).toHaveValue(title);
    expect(w.requests()).toBe(0);
  });

  it('is created by Save with everything typed, in one request', async () => {
    const w = world();
    render(<Screen world={w} />);
    expand('MC2');
    fireEvent.click(within(rowOf('MC2')).getByRole('button', { name: 'Add below' }));
    type('Title', 'Baby dedication');
    type('Duration', '4:30');
    press('Save');
    await closed();
    expect(w.requests()).toBe(1);
    const [input] = w.send.mock.calls[0];
    expect(input.newRows).toEqual([expect.objectContaining({ title: 'Baby dedication', durationMinutes: 4.5, afterItemId: ACT.mc2 })]);
    expect(titles()).toContain('Baby dedication');
    expect(flow().querySelector('.v3-dm-draft')).toBeNull();
  });

  it('leaves nothing on Cancel, and Undo brings it back', async () => {
    const w = world();
    render(<Screen world={w} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    type('Title', 'Baby dedication');
    press('Cancel');
    await closed();
    expect(flow().querySelector('.v3-dm-draft')).toBeNull();
    expect(screen.getByText('Changes to Baby dedication discarded')).toBeInTheDocument();
    fireEvent.click(document.querySelector('.v3-dt-undo')!);
    await waitFor(() => expect(field('Title')).toHaveValue('Baby dedication'));
    expect(w.requests()).toBe(0);
  });
});

describe('the editor over a stored activity', () => {
  it('keeps Save off until something changed, marks the field, and leaves the row behind as stored', () => {
    const w = world();
    render(<Screen world={w} />);
    openEditorOn('MC2');
    expect(within(editor()!).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(within(editor()!).queryByText('Changes save as you type.')).toBeNull();
    type('Title', 'MC2 and offering');
    expect(within(editor()!).getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(within(editor()!).getByText('Not saved yet.')).toBeInTheDocument();
    expect(within(editor()!).getAllByText('Changed')).toHaveLength(1);
    expect(titles()).toContain('MC2');
    expect(titles()).not.toContain('MC2 and offering');
    expect(screen.getByText('1 not saved')).toBeInTheDocument();
    expect(w.requests()).toBe(0);
  });

  it('shows the unit and the seconds hint, and the times follow the draft', () => {
    render(<Screen world={world()} />);
    openEditorOn('MC2');
    const cell = () => field('Duration').parentElement!;
    expect(cell()).toHaveTextContent('min');
    expect(within(editor()!).getByText('For seconds, type 4:30.')).toBeInTheDocument();
    const before = editor()!.querySelector('[id$="-ripple"]')!.textContent;
    type('Duration', '4:30');
    expect(cell()).not.toHaveTextContent('min');
    expect(editor()!.querySelector('[id$="-ripple"]')!.textContent).not.toBe(before);
  });

  it.each([
    ['X', () => press('Close editor')],
    ['Escape', () => fireEvent.keyDown(field('Title'), { key: 'Escape' })],
    ['the scrim', () => fireEvent.click(document.querySelector('.v3-ed-scrim')!)],
    ['another activity', () => openEditorOn('MC1')],
  ])('asks first on %s, and Discard sends nothing', async (_name, leave) => {
    const w = world();
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    leave();
    const dialog = question('MC2')!;
    expect(dialog).toHaveTextContent('1 change is not stored yet, and nobody else sees it.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(question('MC2')).toBeNull());
    expect(w.requests()).toBe(0);
  });

  it('saves with Ctrl+S, in one request', async () => {
    const w = world();
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    fireEvent.keyDown(document.body, { key: 's', ctrlKey: true });
    await closed();
    expect(w.requests()).toBe(1);
    expect(titles()).toContain('MC2 and offering');
  });

  it.each([
    ['an empty title', 'Title', '', TITLE_REQUIRED],
    ['a bad duration', 'Duration', '4x', DURATION_INVALID],
    ['an emptied duration', 'Duration', '', DURATION_INVALID],
  ])('goes to %s on Save and sends nothing', (_name, name, value, words) => {
    const w = world();
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type(name, value);
    fireEvent.blur(field(name));
    press('Save');
    expect(within(editor()!).getByText(words)).toBeInTheDocument();
    expect(field(name)).toHaveValue(value);
    expect(field(name)).toHaveFocus();
    expect(w.requests()).toBe(0);
  });

  it('keeps every typed letter after a Save that failed, with Try again', async () => {
    const w = world();
    w.send.mockResolvedValue({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    press('Save');
    await waitFor(() => expect(within(editor()!).getByRole('alert')).toHaveTextContent('Could not save. Your changes are still here.'));
    expect(field('Title')).toHaveValue('MC2 and offering');
    expect(within(editor()!).getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('names the field that did not save', async () => {
    const w = world();
    w.send.mockImplementation(async (input) => {
      const all = stored(input);
      if (all.status === 'failed') return all;
      return { ...all, status: 'partial', items: all.items.map((item) => (item.target.kind === 'field' && item.target.field === 'DURATION' ? { ...item, state: 'not-stored' } : item)) };
    });
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    type('Duration', '4');
    press('Save');
    await waitFor(() => expect(within(editor()!).getByRole('alert')).toHaveTextContent('Duration is not saved. The title is saved.'));
    expect(field('Duration')).toHaveValue('4');
  });

  it("shows someone else's saved value and overwrites nothing without a pick", async () => {
    const w = world();
    w.send.mockResolvedValue({
      status: 'review',
      items: [],
      conflicts: [
        {
          target: { kind: 'field', itemId: ACT.mc2, field: 'DURATION' },
          itemId: ACT.mc2,
          kind: 'value',
          field: 'DURATION',
          yours: '4',
          theirs: '6',
          by: { personId: 2, displayName: 'Paolo Reyes', changedAt: '2026-12-13T01:44:00.000Z' },
        },
      ],
      newIds: {},
      changes: [],
      history: { recorded: false, reason: 'unchanged' },
    });
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Duration', '4');
    press('Save');
    await waitFor(() => expect(within(editor()!).getByRole('alert')).toHaveTextContent('Paolo Reyes saved Duration while you were editing. Yours is not saved.'));
    press('Save');
    expect(within(editor()!).getByRole('button', { name: 'Keep mine' })).toHaveFocus();
    expect(w.send).toHaveBeenCalledTimes(1);
    press('Use Paolo’s');
    await waitFor(() => expect(field('Duration')).toHaveValue('6'));
    expect(w.send).toHaveBeenCalledTimes(1);
  });
});

describe('what happens around a Save and a Discard', () => {
  it('lets the person go on once a Save they tried to leave has answered', async () => {
    const w = world();
    let answer = () => undefined as void;
    w.send.mockImplementation((input) => new Promise((resolve) => (answer = () => resolve(stored(input)))));
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    press('Save');
    press('Close editor');
    expect(question('MC2')).not.toBeNull();
    await act(async () => answer());
    await closed();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(w.requests()).toBe(1);
  });

  it('copies what was just saved when Duplicate asked first', async () => {
    const w = world();
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    rowMenu('MC2', 'Duplicate');
    fireEvent.click(within(question('MC2')!).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(editor()!).getByRole('heading', { name: 'New activity' })).toBeInTheDocument());
    expect(field('Title')).toHaveValue('MC2 and offering');
  });

  it('keeps an added row in its place when the draft row above it is discarded', async () => {
    const w = world();
    render(<Screen world={w} />);
    expand('MC2');
    fireEvent.click(within(rowOf('MC2')).getByRole('button', { name: 'Add below' }));
    type('Title', 'Baby dedication');
    rowMenu('Just A Minute', 'Add above');
    fireEvent.click(within(question('Baby dedication')!).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(field('Title')).toHaveValue('New activity'));
    const all = titles();
    const at = all.findIndex((text) => text?.endsWith('Draft not saved'));
    expect([all[at - 1], all[at + 1]]).toEqual(['MC2', 'Just A Minute']);
  });

  it('brings discarded moves back with Save and Cancel', async () => {
    const w = world();
    render(<Screen world={w} />);
    rowMenu('MC2', 'Move up');
    // The first Escape lets go of the row, the second leaves reordering.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Save 1 change?' })).getByRole('button', { name: 'Discard' }));
    fireEvent.click(document.querySelector('.v3-dt-undo')!);
    await waitFor(() => expect(within(bar()).getByRole('button', { name: 'Save' })).toBeEnabled());
    expect(screen.getByText('1 not saved')).toBeInTheDocument();
    expect(w.requests()).toBe(0);
  });

  it('takes the changes of a deleted activity with it', async () => {
    const w = world();
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    rowMenu('MC2', 'Delete');
    fireEvent.click(screen.getByRole('button', { name: 'Delete activity' }));
    await waitFor(() => expect(screen.queryByText('1 not saved')).toBeNull());
    fireEvent.click(within(bar()).getByRole('button', { name: 'Table' }));
    expect(screen.queryByRole('dialog', { name: /^Save / })).toBeNull();
    expect(w.send).not.toHaveBeenCalled();
  });

  it('asks in Review about a row moved two ways, with nothing picked and Save off until it is', async () => {
    const w = world();
    w.send.mockResolvedValueOnce({
      status: 'review',
      items: [],
      conflicts: [
        {
          target: { kind: 'move', itemId: ACT.mc2 },
          itemId: ACT.mc2,
          kind: 'moved',
          yoursAfterItemId: ACT.mc1,
          theirsAfterItemId: ACT.sermon,
          by: { personId: 2, displayName: 'Paolo Reyes', changedAt: '2026-12-13T01:44:00.000Z' },
        },
      ],
      newIds: {},
      changes: [],
      history: { recorded: false, reason: 'unchanged' },
    });
    render(<Screen world={w} />);
    rowMenu('MC2', 'Move up');
    fireEvent.click(within(bar()).getByRole('button', { name: 'Save' }));
    const review = await screen.findByRole('dialog', { name: '1 change to review' });
    expect(within(review).getAllByRole('radio', { checked: false })).toHaveLength(2);
    const save = within(review).getByRole('button', { name: 'Save 1 change' });
    expect(save).toBeDisabled();
    fireEvent.click(within(review).getByRole('radio', { name: /Your order/ }));
    fireEvent.click(save);
    await waitFor(() => expect(w.send).toHaveBeenCalledTimes(2));
    const [again] = w.send.mock.calls[1];
    expect(again.moves).toEqual([expect.objectContaining({ itemId: ACT.mc2, afterItemId: ACT.mc1 })]);
    // Sent against their order, so the server does not ask again.
    expect(again.baseOrder.indexOf(ACT.mc2)).toBe(again.baseOrder.indexOf(ACT.sermon) + 1);
  });

  it('drops a kept draft on Discard', async () => {
    const device = await openDraftDevice(createFakeIndexedDb());
    const w = world({ identity: true, device });
    const first = render(<Screen world={w} />);
    await act(() => new Promise((r) => setTimeout(r, 30)));
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    await waitFor(async () => expect(await device.load(PERSON, w.plan.channelId)).not.toBeNull());
    first.unmount();
    render(<Screen world={w} />);
    await waitFor(() => expect(found()).not.toBeNull());
    fireEvent.click(within(found()!).getByRole('button', { name: 'Discard' }));
    await waitFor(async () => expect(await device.load(PERSON, w.plan.channelId)).toBeNull());
    expect(w.requests()).toBe(0);
  });
});

describe('a duration of 4:30 stays to the second', () => {
  const open = () => {
    const w = world();
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Duration', '4:30');
    fireEvent.blur(field('Duration'));
    return w;
  };

  it('through the draft', () => {
    open();
    expect(field('Duration')).toHaveValue('4:30');
  });

  it('through Save', async () => {
    const w = open();
    press('Save');
    await closed();
    expect(w.send.mock.calls[0][0].fields).toEqual([expect.objectContaining({ field: 'DURATION', value: '4.500000' })]);
    openEditorOn('MC2');
    expect(field('Duration')).toHaveValue('4:30');
  });

  it('through Cancel, which puts the stored value back', async () => {
    open();
    press('Cancel');
    await closed();
    openEditorOn('MC2');
    expect(field('Duration')).toHaveValue('5');
  });

  it('through Undo of a Cancel', async () => {
    open();
    press('Cancel');
    await closed();
    fireEvent.click(document.querySelector('.v3-dt-undo')!);
    await waitFor(() => expect(field('Duration')).toHaveValue('4:30'));
  });

  it('through the draft kept on the device', async () => {
    const device = await openDraftDevice(createFakeIndexedDb());
    const w = world({ identity: true, device });
    const first = render(<Screen world={w} />);
    await act(() => new Promise((r) => setTimeout(r, 30)));
    openEditorOn('MC2');
    type('Duration', '4:30');
    await waitFor(async () => expect(await device.load(PERSON, w.plan.channelId)).not.toBeNull());
    first.unmount();
    render(<Screen world={w} />);
    await waitFor(() => expect(found()).not.toBeNull());
    expect(found()).toHaveTextContent('1 change to MC2');
    fireEvent.click(within(found()!).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(field('Duration')).toHaveValue('4:30'));
    expect(w.requests()).toBe(0);
  });
});

describe('with an open draft nothing is sent by itself', () => {
  function open() {
    const w = world();
    const view = render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    return { w, view };
  }

  it('when the page is hidden', async () => {
    const { w } = open();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await act(() => new Promise((r) => setTimeout(r, 30)));
    delete (document as { visibilityState?: unknown }).visibilityState;
    expect(w.requests()).toBe(0);
  });

  it('when the page is closed, after the browser warned', async () => {
    const { w } = open();
    const leaving = new Event('beforeunload', { cancelable: true });
    act(() => void window.dispatchEvent(leaving));
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(leaving.defaultPrevented).toBe(true);
    expect(w.requests()).toBe(0);
  });

  it('when it is left idle', () => {
    jest.useFakeTimers();
    const { w } = open();
    act(() => void jest.advanceTimersByTime(30 * 60_000));
    expect(w.requests()).toBe(0);
  });

  it('when typing pauses', () => {
    jest.useFakeTimers();
    const { w } = open();
    act(() => void jest.advanceTimersByTime(3_000));
    type('Title', 'MC2 and the offering');
    act(() => void jest.advanceTimersByTime(3_000));
    expect(w.requests()).toBe(0);
  });

  it('when the connection comes back', async () => {
    const { w, view } = open();
    view.rerender(<Screen world={w} offline />);
    expect(within(editor()!).getByRole('button', { name: 'Save' })).toBeDisabled();
    view.rerender(<Screen world={w} />);
    act(() => void window.dispatchEvent(new Event('online')));
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(within(editor()!).getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(w.requests()).toBe(0);
  });

  it('on a service switch, which asks first', async () => {
    const w = world();
    const onPickService = jest.fn();
    const window_ = { start: 8 * 60, end: 10 * 60 };
    const services = [
      { id: w.plan.channelId, title: 'Sunday Service', time: '9:00 AM', window: window_ },
      { id: 9999, title: 'Sunday Service', time: '11:00 AM', window: window_ },
    ];
    render(<Screen world={w} entry="tab" services={services} onPickService={onPickService} />);
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    fireEvent.click(screen.getByRole('button', { name: /Choose another service today$/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /11:00 AM/ }));
    expect(question('MC2')).not.toBeNull();
    expect(onPickService).not.toHaveBeenCalled();
    expect(w.requests()).toBe(0);
    fireEvent.click(within(question('MC2')!).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(onPickService).toHaveBeenCalledWith(9999));
    expect(w.requests()).toBe(0);
  });

  it('when the editor closes', async () => {
    jest.useFakeTimers();
    const { w } = open();
    press('Close editor');
    fireEvent.click(within(question('MC2')!).getByRole('button', { name: 'Discard' }));
    await act(() => jest.advanceTimersByTimeAsync(5_000));
    expect(editor()).toBeNull();
    expect(w.requests()).toBe(0);
  });
});

describe('reordering', () => {
  it('sends no move before Save, then all of them in one request', async () => {
    const w = world();
    render(<Screen world={w} />);
    rowMenu('MC2', 'Move up');
    expect(bar()).toHaveTextContent('Reordering');
    expect(within(bar()).queryByRole('button', { name: 'Done' })).toBeNull();
    expect(screen.getByText('1 not saved')).toBeInTheDocument();
    fireEvent.click(within(bar()).getByRole('button', { name: 'Move up' }));
    expect(titles().indexOf('MC2')).toBeLessThan(titles().indexOf('MC1'));
    expect(w.requests()).toBe(0);
    fireEvent.click(within(bar()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(bar()).queryByRole('button', { name: 'Cancel' })).toBeNull());
    expect(w.requests()).toBe(1);
    expect(w.send.mock.calls[0][0].moves).toEqual([expect.objectContaining({ itemId: ACT.mc2 })]);
    expect(titles().indexOf('MC2')).toBeLessThan(titles().indexOf('MC1'));
  });

  it('puts the order back on Cancel', () => {
    const w = world();
    render(<Screen world={w} />);
    const before = titles();
    rowMenu('MC2', 'Move up');
    fireEvent.click(within(bar()).getByRole('button', { name: 'Cancel' }));
    expect(titles().map((t) => t)).toEqual(before);
    expect(screen.getByText('1 change discarded')).toBeInTheDocument();
    expect(w.requests()).toBe(0);
  });
});

describe('what is stored at once, and who sees a draft', () => {
  it('deletes in Cards after its confirm', async () => {
    const w = world();
    render(<Screen world={w} />);
    rowMenu('MC2', 'Delete');
    fireEvent.click(screen.getByRole('button', { name: 'Delete activity' }));
    await waitFor(() => expect(w.actions.deleteActivity).toHaveBeenCalledTimes(1));
    expect(w.send).not.toHaveBeenCalled();
  });

  it('asks before the Table takes its place', () => {
    const w = world();
    render(<Screen world={w} />);
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    fireEvent.click(within(bar()).getByRole('button', { name: 'Table' }));
    expect(screen.getByRole('dialog', { name: 'Save changes to MC2?' })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Table grid' })).toBeNull();
  });

  it('gives a viewer no Save, no marks and no draft, also with one kept on the device', async () => {
    const device = await openDraftDevice(createFakeIndexedDb());
    const planner = world({ identity: true, device });
    const first = render(<Screen world={planner} />);
    await act(() => new Promise((r) => setTimeout(r, 30)));
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    await waitFor(async () => expect(await device.load(PERSON, planner.plan.channelId)).not.toBeNull());
    first.unmount();
    const w = world({ canEdit: false, identity: true, device });
    render(<Screen world={w} />);
    await act(() => new Promise((r) => setTimeout(r, 60)));
    expect(found()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add activity' })).toBeNull();
    expect(document.querySelector('[class*="v3-dm-"]')).toBeNull();
  });

  it('changes nothing while the switch is off: typing, adding and moving are stored as before', async () => {
    const w = world();
    render(<Screen world={w} on={false} />);
    openEditorOn('MC2');
    expect(within(editor()!).getByText('Changes save as you type.')).toBeInTheDocument();
    expect(within(editor()!).queryByText('For seconds, type 4:30.')).toBeNull();
    type('Title', 'MC2 and offering');
    press('Done');
    await closed();
    await waitFor(() => expect(w.fieldSave).toHaveBeenCalled());
    rowMenu('Sermon', 'Move up');
    await waitFor(() => expect(w.actions.moveActivity).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add activity' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await waitFor(() => expect(w.actions.addActivity).toHaveBeenCalled());
    expect(w.send).not.toHaveBeenCalled();
  });
});
