/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import { sectionPlan } from '@/v3/sections/fixtures/rows';
import { blockHtml, type ClipBlock } from '../../block/format';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { Harness, barText, draftSend, pressSave } from '../../__fixtures__/harness';

/*
 * Issue 671 D on the real workspace and grid: a block copied in one service and pasted in another, through the keys,
 * the browser's paste event and the menu.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
// A test's keys are made by a script, which no paste event follows. A test of that event says how long the key
// waits. The module is reached through the mock alone, so that the file also loads over a tree without it, where each
// test fails by what the grid does. Virtual only there: Jest keeps module ids for every file a worker runs, so a virtual
// mock of a file that exists is passed over by a grid that an earlier file has loaded.
jest.mock(
  '../source',
  () => {
    try {
      const actual = jest.requireActual<typeof import('../source')>('../source');
      return { ...actual, pasteKeyWait: jest.fn(actual.pasteKeyWait) };
    } catch {
      return { PASTE_EVENT_MS: 400, forgetCopy: (): void => undefined, pasteKeyWait: jest.fn() };
    }
  },
  // eslint-disable-next-line @typescript-eslint/no-var-requires -- this call runs before the imports
  { virtual: !require('node:fs').existsSync(require('node:path').join(__dirname, '../source.ts')) },
);
const source = () => jest.requireMock<typeof import('../source')>('../source');
const keyWait = jest.mocked(source().pasteKeyWait);
const scriptWait = keyWait.getMockImplementation()!;
const realKey = (wait: number) => keyWait.mockReturnValueOnce(wait);

const BASE = fixturePlan({ canEdit: true });
const SONGS = { [ACT.fastSongs]: [{ id: 911, title: 'Morning Mercies', key: 'E' }], [ACT.slowSongs]: [{ id: 912, title: 'Steadfast', key: 'D' }] };

const changed = (plan: ServicePlan, change: (activity: PlanActivity) => Partial<PlanActivity>): ServicePlan => ({
  ...plan,
  activities: plan.activities.map((activity) => ({ ...activity, ...change(activity) })),
});

/** 9 AM: two songs, one of them with a key of its own in this service. */
const NINE = changed(BASE, (activity) => {
  const song = activity.id === ACT.fastSongs ? 911 : activity.id === ACT.slowSongs ? 912 : null;
  if (song === null) return {};
  return {
    songItemId: song,
    fields: { ...activity.fields, SONGITEMID: String(song) },
    ...(activity.id === ACT.fastSongs ? { songKeys: 'G' } : {}),
  };
});

/** 11 AM: names and lengths only, other row ids, no Main instrument, and it never held a song. */
const eleven = (over: Partial<ServicePlan> & { songKeysEnabled?: true } = {}): ServicePlan => {
  const empty = changed(BASE, (activity) => ({
    id: activity.id + 5000,
    detail: '',
    fields: {},
    songItemId: null,
    people: activity.people.map((cell) => ({ ...cell, names: [] })),
    teamNotes: activity.teamNotes.filter((note) => note.key !== 'MAININSTRUMENT').map((note) => ({ ...note, value: '' })),
  }));
  return { ...empty, channelId: 2292, columns: empty.columns.filter((column) => column.key !== 'MAININSTRUMENT'), ...over };
};

const grid = () => screen.getByRole('table', { name: /^(Table grid|Runsheet table)$/ });
const cell = (at: string) => grid().querySelector<HTMLElement>('[data-cell="' + at + '"]')!;
const select = (at: string) => fireEvent.click(cell(at));
const key = (at: string, k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(cell(at), { key: k, ...init });
const marked = (attr = 'data-rg') => Array.from(grid().querySelectorAll('[' + attr + ']'), (el) => el.getAttribute('data-cell'));
const said = () => document.querySelector('[data-block-note]')?.textContent ?? '';
const undoButton = () => screen.getByRole('button', { name: 'Undo' });
const settle = (ms = 0) => act(async () => void (await new Promise((done) => setTimeout(done, ms))));

/** Fast Songs to MC2, Activity to Main instrument. */
function copyBlock() {
  select('5:0');
  key('5:0', 'ArrowDown', { shiftKey: true });
  key('5:0', 'ArrowDown', { shiftKey: true });
  key('5:0', 'ArrowDown', { shiftKey: true });
  for (let i = 0; i < 4; i += 1) key('5:0', 'ArrowRight', { shiftKey: true });
  key('5:0', 'c', { ctrlKey: true });
}

async function pasteAt(at: string) {
  select(at);
  key(at, 'v', { ctrlKey: true });
  await settle();
}

/** A paste as the browser raises it, on whatever has the focus. */
function pasteEvent(forms: Record<string, string>) {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
  event.clipboardData = { getData: (type: string) => forms[type] ?? '' };
  act(() => void document.activeElement!.dispatchEvent(event));
  return event;
}

beforeEach(() => {
  // A wait that a failed test set and no key took would be the next test's.
  keyWait.mockReset().mockImplementation(scriptWait);
  source().forgetCopy();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});
afterEach(async () => {
  cleanup();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  // A test's stand-in clipboard goes with it, also where the test failed.
  delete (navigator as { clipboard?: unknown }).clipboard;
  delete (document as { execCommand?: unknown }).execCommand;
  jest.restoreAllMocks();
});

describe('a block copied in one service and pasted in another', () => {
  async function copyThenPaste(to: ServicePlan) {
    const first = render(<Harness plan={NINE} songs={SONGS} />);
    copyBlock();
    first.unmount();
    const send = draftSend();
    render(<Harness plan={to} send={send} />);
    await pasteAt('5:0');
    return send;
  }
  const sent = (send: jest.Mock) => (send.mock.calls[0][0] as SaveDraftInput).fields.map(({ itemId, field, value }) => [itemId - 5000, field, value]);

  it('brings people and songs by name, names the column this service lacks, and is one Undo step', async () => {
    const plan = eleven();
    await copyThenPaste(plan);
    expect(cell('5:0')).toHaveTextContent('Morning Mercies');
    expect(cell('7:0')).toHaveTextContent('Steadfast');
    expect(cell('5:2')).toHaveTextContent('Ana Lopez, Carlo Mendoza');
    expect(cell('6:3')).toHaveTextContent('Welcome and invite for prayer.');
    expect(said()).toBe('Main instrument is not in this service. It was left out.');
    // The pasted area is the block, from the selected cell.
    expect(marked()).toHaveLength(16);
    expect(cell('5:0')).toHaveAttribute('data-selected');
    expect(marked('data-cp')).toEqual([]);
    expect(barText()).toContain('not saved');
    fireEvent.click(undoButton());
    expect(barText()).toBe('');
    expect(cell('5:0')).not.toHaveTextContent('Morning Mercies');
    expect(cell('5:2')).not.toHaveTextContent('Ana Lopez');
    expect(undoButton()).toBeDisabled();
  });

  it('saves the key a song was played in after its song, and never the library key', async () => {
    const send = await copyThenPaste(eleven({ songKeysEnabled: true }));
    await pressSave();
    const songs = sent(send).filter(([, field]) => field === 'SONGITEMID' || field === 'SONGKEYS');
    // Slow Songs had no key of its own: its library key, D, is not carried. The draft lists keys after songs.
    expect(songs).toEqual([
      [ACT.fastSongs, 'SONGITEMID', '911'],
      [ACT.slowSongs, 'SONGITEMID', '912'],
      [ACT.fastSongs, 'SONGKEYS', 'G'],
    ]);
  });

  it('writes the song alone where the runsheet holds no key per service', async () => {
    const send = await copyThenPaste(eleven());
    await pressSave();
    expect(sent(send).filter(([, field]) => field === 'SONGKEYS')).toEqual([]);
    expect(sent(send).filter(([, field]) => field === 'SONGITEMID')).toHaveLength(2);
  });

  it('empties the old key for a song without one, also when it is the same song again', async () => {
    const stale = changed(eleven({ songKeysEnabled: true }), (activity) =>
      activity.id === ACT.slowSongs + 5000 ? { songItemId: 912, songKeys: 'A', fields: { SONGITEMID: '912', SONGKEYS: 'A' } } : {},
    );
    const send = await copyThenPaste(stale);
    await pressSave();
    expect(sent(send)).toContainEqual([ACT.slowSongs, 'SONGKEYS', '']);
  });

  it('empties the stored key when its song is pasted back over another one, unsaved', async () => {
    const held = changed(eleven({ songKeysEnabled: true }), (activity) =>
      activity.id === ACT.slowSongs + 5000 ? { songItemId: 912, songKeys: 'A', fields: { SONGITEMID: '912', SONGKEYS: 'A' } } : {},
    );
    const send = draftSend();
    render(<Harness plan={held} send={send} />);
    const pasteSong = (id: number) => {
      select('7:0');
      cell('7:0').focus();
      pasteEvent({
        'text/html': blockHtml({
          v: 1,
          columns: [{ key: 'ACTIVITYTITLE', label: 'Activity', kind: 'title' }],
          rows: [{ cells: [{ kind: 'title', title: '', song: { id, title: 'Song ' + id } }] }],
        }),
      });
    };
    // The first drops the shown key with its song. The second brings the stored song back, whose stored key would
    // come back with it.
    pasteSong(920);
    pasteSong(912);
    await pressSave();
    expect(sent(send)).toEqual([[ACT.slowSongs, 'SONGKEYS', '']]);
  });

  it('takes a song and its key back together with Undo after the Save, and stores that on the next Save', async () => {
    const send = await copyThenPaste(eleven({ songKeysEnabled: true }));
    await pressSave();
    expect(barText()).not.toContain('not saved');
    // After a Save each stored cell is a step of its own, as everywhere: songs saved with a key share one with it.
    await act(async () => void fireEvent.click(undoButton()));
    expect(cell('5:0')).not.toHaveTextContent('Morning Mercies');
    await pressSave();
    const back = (send.mock.calls[1][0] as SaveDraftInput).fields.map(({ itemId, field, value }) => [itemId - 5000, field, value]);
    expect(back).toEqual([
      [ACT.fastSongs, 'SONGITEMID', ''],
      [ACT.fastSongs, 'SONGKEYS', ''],
    ]);
  });

  it('counts nothing when what is pasted is what the cells hold', async () => {
    render(<Harness plan={NINE} songs={SONGS} />);
    copyBlock();
    // The block's first cell is the selected one still.
    key('5:0', 'v', { ctrlKey: true });
    await settle();
    expect(barText()).toBe('');
    expect(undoButton()).toBeDisabled();
    expect(marked('data-cp')).toEqual([]);
    expect(marked()).toHaveLength(20);
  });
});

describe("the browser's paste event", () => {
  it('pastes what it carries, once, also after the key that raised it', async () => {
    render(<Harness />);
    select('8:3');
    key('8:3', 'c', { ctrlKey: true });
    select('3:3');
    act(() => cell('3:3').focus());
    realKey(0);
    expect(key('3:3', 'v', { ctrlKey: true })).toBe(true);
    const event = pasteEvent({ 'text/plain': 'From elsewhere' });
    expect(event.defaultPrevented).toBe(true);
    await settle();
    // Had the key's own read run too, the last copy here would now stand over these words.
    expect(cell('3:3')).toHaveTextContent('From elsewhere');
    expect(cell('3:3')).not.toHaveTextContent('Tithes and offerings');
  });

  it('takes the block it carries over the last copy here', async () => {
    const first = render(<Harness />);
    select('8:3');
    act(() => cell('8:3').focus());
    const data: Record<string, string> = {};
    document.execCommand = jest.fn(() => {
      const event = new Event('copy', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
      event.clipboardData = { setData: (type: string, value: string) => (data[type] = value) };
      document.dispatchEvent(event);
      return true;
    });
    key('8:3', 'c', { ctrlKey: true });
    select('6:3');
    key('6:3', 'c', { ctrlKey: true });
    const [mc1] = [data['text/html']];
    select('8:3');
    key('8:3', 'c', { ctrlKey: true });
    first.unmount();
    render(<Harness />);
    select('3:3');
    act(() => cell('3:3').focus());
    // The words beside the block are unrelated: what lands is the block's.
    pasteEvent({ 'text/html': mc1, 'text/plain': 'Only the words' });
    expect(cell('3:3')).toHaveTextContent('Welcome and invite for prayer.');
    expect(cell('3:3')).not.toHaveTextContent('Only the words');
  });

  it('is the only paste when macOS hands it over after the Cmd key', async () => {
    const read = jest.fn(async () => 'read by the key');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: read } });
    render(<Harness />);
    select('3:3');
    act(() => cell('3:3').focus());
    realKey(source().PASTE_EVENT_MS);
    key('3:3', 'v', { metaKey: true });
    // What the grid asks with: a Cmd key waits longer than a Ctrl key.
    expect(keyWait).toHaveBeenLastCalledWith({ isTrusted: false, metaKey: true });
    await settle(30);
    pasteEvent({ 'text/plain': 'From elsewhere' });
    await settle(source().PASTE_EVENT_MS + 100);
    expect(cell('3:3')).toHaveTextContent('From elsewhere');
    expect(read).not.toHaveBeenCalled();
  });

  it("drops the key's read when its paste event comes while the read is pending", async () => {
    let answer: (text: string) => void = () => undefined;
    const readText = jest.fn(() => new Promise<string>((done) => (answer = done)));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } });
    render(<Harness />);
    select('3:3');
    act(() => cell('3:3').focus());
    realKey(0);
    key('3:3', 'v', { ctrlKey: true });
    expect(keyWait).toHaveBeenLastCalledWith({ isTrusted: false, metaKey: false });
    await settle(10);
    expect(readText).toHaveBeenCalled();
    pasteEvent({ 'text/plain': 'From the event' });
    await act(async () => answer('From the late read'));
    expect(cell('3:3')).toHaveTextContent('From the event');
  });

  it('says there is nothing to paste for a picture, and keeps the cells', () => {
    render(<Harness />);
    select('8:3');
    key('8:3', 'c', { ctrlKey: true });
    select('3:3');
    act(() => cell('3:3').focus());
    const before = cell('3:3').textContent;
    const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    event.clipboardData = { getData: () => '', types: ['Files'] };
    act(() => void cell('3:3').dispatchEvent(event));
    expect(within(cell('3:3')).getByRole('alert')).toHaveTextContent('Nothing to paste.');
    expect(cell('3:3').textContent).toContain(before!);
    expect(barText()).toBe('');
  });

  it('is left to an open cell, and to someone who may only read', () => {
    const view = render(<Harness />);
    // A title's box, not the text editor, which takes a paste event itself.
    select('3:0');
    key('3:0', 'F2');
    act(() => within(cell('3:0')).getByRole('textbox').focus());
    expect(pasteEvent({ 'text/plain': 'x' }).defaultPrevented).toBe(false);
    view.unmount();
    render(<Harness plan={fixturePlan({ canEdit: false })} />);
    select('3:3');
    act(() => cell('3:3').focus());
    const before = grid().textContent;
    pasteEvent({ 'text/plain': 'x' });
    expect(grid().textContent).toBe(before);
  });
});

describe("the block menu's Paste", () => {
  it('starts at the selected cell, not at the cell the menu was opened on', async () => {
    render(<Harness />);
    select('8:3');
    key('8:3', 'c', { ctrlKey: true });
    select('2:3');
    key('2:3', 'ArrowDown', { shiftKey: true });
    fireEvent.contextMenu(cell('3:3'));
    fireEvent.click(within(screen.getByRole('group', { name: '2 selected cells' })).getByRole('button', { name: 'Paste' }));
    await settle();
    expect(cell('2:3')).toHaveTextContent('Tithes and offerings');
    expect(cell('3:3')).not.toHaveTextContent('Tithes and offerings');
  });
});

describe('where a paste lands', () => {
  it('leaves a deleted row as it was, says so, and saves nothing into it', async () => {
    const send = draftSend();
    render(<Harness send={send} />);
    select('8:3');
    key('8:3', 'c', { ctrlKey: true });
    fireEvent.contextMenu(cell('6:3'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete row' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete row' }));
    const before = cell('6:3').textContent;
    await pasteAt('6:3');
    expect(cell('6:3').textContent).toBe(before);
    expect(said()).toBe('1 cell takes no paste. Left as it was.');
    await pressSave();
    expect((send.mock.calls[0][0] as SaveDraftInput).fields).toEqual([]);
  });

  it('starts the block left of the selected cell where this service has that column before it', async () => {
    const first = render(<Harness />);
    // Main instrument and LED of MC2.
    select('8:4');
    key('8:4', 'ArrowRight', { shiftKey: true });
    key('8:4', 'c', { ctrlKey: true });
    first.unmount();
    const columns = [...BASE.columns];
    const band = columns.findIndex((column) => column.key === 'MAININSTRUMENT');
    [columns[band], columns[band + 1]] = [columns[band + 1], columns[band]];
    render(<Harness plan={{ ...BASE, columns }} />);
    await pasteAt('3:5');
    expect(marked()).toEqual(['3:4', '3:5']);
    expect(cell('3:4')).toHaveAttribute('data-selected');
  });

  it('keeps to its row when rows change, and leaves the selection where the person has gone, while the clipboard is read', async () => {
    let answer: (items: unknown[]) => void = () => undefined;
    render(<Harness />);
    select('8:3');
    key('8:3', 'c', { ctrlKey: true });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: () => new Promise<unknown[]>((done) => (answer = done)) } });
    await pasteAt('3:3');
    // A row goes in above, and the person selects another cell.
    fireEvent.contextMenu(cell('1:3'));
    fireEvent.click(screen.getByRole('button', { name: 'Insert above' }));
    await act(async () => {});
    fireEvent.keyDown(within(cell('1:0')).getByRole('textbox'), { key: 'Escape' });
    select('6:3');
    await act(async () => answer([]));
    expect(cell('4:3')).toHaveTextContent('Tithes and offerings');
    expect(cell('3:3')).not.toHaveTextContent('Tithes and offerings');
    expect(cell('6:3')).toHaveAttribute('data-selected');
  });

  it("keeps to its activity when rows move while the key waits for the browser's paste event", async () => {
    render(<Harness />);
    select('8:3');
    key('8:3', 'c', { ctrlKey: true });
    select('3:3');
    realKey(200);
    key('3:3', 'v', { ctrlKey: true });
    // No paste event comes, and a row goes in above before the clipboard is read.
    fireEvent.contextMenu(cell('1:3'));
    fireEvent.click(screen.getByRole('button', { name: 'Insert above' }));
    await settle(300);
    expect(cell('4:3')).toHaveTextContent('Tithes and offerings');
    expect(cell('3:3')).not.toHaveTextContent('Tithes and offerings');
  });

  it('keeps the library key of a song picked in this service when its copy is pasted', async () => {
    const found: WorkspaceSong = { id: '3', title: 'Even Here', key: 'C' };
    render(<Harness services={{ searchSongs: async () => [found] }} />);
    fireEvent.contextMenu(cell('2:0'));
    fireEvent.click(within(await screen.findByRole('group', { name: /row actions for/ })).getByRole('button', { name: 'Add song' }));
    const dialog = await screen.findByRole('dialog', { name: /^Song, / });
    fireEvent.change(within(dialog).getByPlaceholderText('Search by title'), { target: { value: 'Even' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Even Here/ }));
    select('2:0');
    key('2:0', 'c', { ctrlKey: true });
    await pasteAt('3:0');
    expect(cell('3:0')).toHaveTextContent('Even Here Original key C');
    expect(cell('2:0')).toHaveTextContent('Even Here Original key C');
  });
});

describe('a paste while a Save is on its way', () => {
  it('changes no cell, neither by a read that was pending nor by the paste event', async () => {
    let answer: (items: unknown[]) => void = () => undefined;
    const send = jest.fn(() => new Promise<SaveDraftResult>(() => undefined));
    render(<Harness send={send} />);
    // Two cells, so that a paste would leave a block behind it.
    select('8:3');
    key('8:3', 'ArrowRight', { shiftKey: true });
    key('8:3', 'c', { ctrlKey: true });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: () => new Promise<unknown[]>((done) => (answer = done)) } });
    await pasteAt('3:3');
    // Something to save, and the Save that never answers.
    select('7:1');
    key('7:1', 'F2');
    fireEvent.change(within(cell('7:1')).getByRole('textbox'), { target: { value: '9' } });
    fireEvent.keyDown(within(cell('7:1')).getByRole('textbox'), { key: 'Enter' });
    await pressSave();
    expect(send).toHaveBeenCalled();
    select('3:3');
    act(() => cell('3:3').focus());
    const before = cell('3:3').textContent;
    await act(async () => answer([]));
    expect(cell('3:3').textContent).toBe(before);
    // The draft engine keeps the cells by itself: only the missing block tells that the grid took no paste at all.
    expect(marked()).toEqual([]);
    pasteEvent({ 'text/plain': 'From elsewhere' });
    expect(cell('3:3').textContent).toBe(before);
  });
});

describe('the same content pasted again on the block a paste made', () => {
  const reordered = (): ServicePlan => {
    const columns = [...BASE.columns];
    const band = columns.findIndex((column) => column.key === 'MAININSTRUMENT');
    [columns[band], columns[band + 1]] = [columns[band + 1], columns[band]];
    return { ...BASE, columns };
  };
  const held = () => [cell('3:4').textContent, cell('3:5').textContent];

  /**
   * Main instrument and LED of MC2, pasted into a service that has them the other way round: the block starts left of
   * the column it was pasted from. Gives what the two cells then hold, each in its own column.
   */
  async function pastedByName() {
    const first = render(<Harness />);
    select('8:4');
    key('8:4', 'ArrowRight', { shiftKey: true });
    key('8:4', 'c', { ctrlKey: true });
    first.unmount();
    const view = render(<Harness plan={reordered()} />);
    await pasteAt('3:5');
    const byName = held();
    expect(byName[0]).not.toBe(byName[1]);
    return { view, byName };
  }
  const pasteAgain = async () => {
    key('3:4', 'v', { ctrlKey: true });
    await settle();
  };
  /** Empties the two cells and keeps the block, so that a paste has to write to be seen. */
  const empty = (byName: (string | null)[]) => {
    key('3:4', 'Delete');
    expect(held()[0]).not.toBe(byName[0]);
    expect(held()[1]).not.toBe(byName[1]);
  };

  it('repeats that paste: every column lands by name again, and the block stays where it is', async () => {
    const { byName } = await pastedByName();
    for (let i = 0; i < 2; i += 1) {
      empty(byName);
      await pasteAgain();
      expect(held()).toEqual(byName);
      expect(marked()).toEqual(['3:4', '3:5']);
      expect(cell('3:4')).toHaveAttribute('data-selected');
    }
  });

  it('holds where React schedules the draws itself, as it does in a browser', async () => {
    const source_ = render(<Harness />);
    select('8:4');
    key('8:4', 'ArrowRight', { shiftKey: true });
    key('8:4', 'c', { ctrlKey: true });
    source_.unmount();
    render(<Harness plan={reordered()} />);
    select('3:5');
    // Outside act: the memory must outlast every draw between the paste and the block it selects.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    env.IS_REACT_ACT_ENVIRONMENT = false;
    cell('3:5').dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true }));
    env.IS_REACT_ACT_ENVIRONMENT = true;
    await waitFor(() => expect(marked()).toEqual(['3:4', '3:5']));
    const byName = held();
    empty(byName);
    await pasteAgain();
    expect(held()).toEqual(byName);
  });

  it('still repeats it for a person who moves on while the clipboard is read', async () => {
    const { byName } = await pastedByName();
    let answer: (items: unknown[]) => void = () => undefined;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: () => new Promise<unknown[]>((done) => (answer = done)) } });
    empty(byName);
    await pasteAgain();
    key('3:4', 'ArrowDown');
    await act(async () => answer([]));
    expect(held()).toEqual(byName);
  });

  it('goes by the normal rule once the columns are in another order', async () => {
    const { view, byName } = await pastedByName();
    const next = reordered();
    const last = next.columns.length - 1;
    [next.columns[last - 1], next.columns[last]] = [next.columns[last], next.columns[last - 1]];
    view.rerender(<Harness plan={next} />);
    expect(marked()).toEqual(['3:4', '3:5']);
    await pasteAgain();
    expect(held()).toEqual([byName[1], byName[0]]);
  });

  it('goes by the normal rule with other content', async () => {
    await pastedByName();
    const other: ClipBlock = {
      v: 1,
      columns: [
        { key: 'MAININSTRUMENT', label: 'Main instrument', kind: 'rich' },
        { key: 'LED', label: 'LED', kind: 'rich' },
      ],
      rows: [{ cells: [{ kind: 'rich', html: '<p>Strings</p>' }, { kind: 'rich', html: '<p>Countdown</p>' }] }],
    };
    act(() => cell('3:4').focus());
    pasteEvent({ 'text/html': blockHtml(other), 'text/plain': 'Strings\tCountdown' });
    // Started in another column than these came from: by position.
    expect(cell('3:4')).toHaveTextContent('Strings');
    expect(cell('3:5')).toHaveTextContent('Countdown');
  });

  it('goes by the normal rule once the selection has been elsewhere, also back on the first cell', async () => {
    const { byName } = await pastedByName();
    key('3:4', 'ArrowDown');
    select('3:4');
    // The same two cells by hand are no block a paste has just made.
    key('3:4', 'ArrowRight', { shiftKey: true });
    await pasteAgain();
    expect(held()).toEqual([byName[1], byName[0]]);
  });

  it('goes by the normal rule once the block is another one', async () => {
    const { byName } = await pastedByName();
    key('3:4', 'ArrowDown', { shiftKey: true });
    await pasteAgain();
    expect(held()).toEqual([byName[1], byName[0]]);
  });

  it('goes by the normal rule in another service', async () => {
    const { view, byName } = await pastedByName();
    view.rerender(<Harness plan={{ ...reordered(), channelId: 2292 }} />);
    expect(marked()).toEqual(['3:4', '3:5']);
    await pasteAgain();
    expect(held()).toEqual([byName[1], byName[0]]);
  });
});

describe('a block made backwards', () => {
  /** A cell's words, without what a screen reader is told of a changed one. */
  const held = (at: string) => cell(at).textContent!.replace(/Changed$/, '');
  const words = () => Array.from(grid().querySelectorAll('[data-cell]'), (el) => el.textContent);
  const last = () => grid().querySelector('tr[data-row="5"]')!.querySelectorAll('[data-cell]').length - 1;

  /** Selects a block from the cell `from`, with Shift and these arrows. */
  function grow(from: string, ...arrows: string[]) {
    select(from);
    for (const arrow of arrows) key(from, 'Arrow' + arrow, { shiftKey: true });
    act(() => cell(from).focus());
  }
  const paste = async (from: string) => {
    key(from, 'v', { ctrlKey: true });
    await settle();
  };
  /** The pasted area is the block, its first cell selected, and the paste has taken the copied mark. */
  function expectArea(area: string[]) {
    expect(marked()).toEqual(area);
    expect(cell(area[0])).toHaveAttribute('data-selected');
    expect(marked('data-cp')).toEqual([]);
  }
  function expectNoChange(before: string[]) {
    expect(words()).toEqual(before);
    expect(barText()).toBe('');
    expect(said()).toBe('');
  }

  it.each([
    ['with Shift+Left', () => '6:3', ['Left'], () => ['6:2', '6:3']],
    ['with Shift+Up', () => '6:3', ['Up'], () => ['5:3', '6:3']],
    ['with both', () => '6:3', ['Up', 'Left'], () => ['5:2', '5:3', '6:2', '6:3']],
    ['at the right edge', () => '6:' + last(), ['Left'], () => ['6:' + (last() - 1), '6:' + last()]],
  ])('made %s, pasted at once, keeps every cell in its own column', async (_, from, arrows, area) => {
    render(<Harness plan={NINE} songs={SONGS} />);
    grow(from(), ...arrows);
    key(from(), 'c', { ctrlKey: true });
    const before = words();
    await paste(from());
    expectArea(area());
    expectNoChange(before);
  });

  const AREA = ['5:2', '5:3', '6:2', '6:3'];

  it('is cut and pasted back where it was', async () => {
    render(<Harness plan={NINE} songs={SONGS} />);
    const before = AREA.map(held);
    grow('6:3', 'Up', 'Left');
    key('6:3', 'x', { ctrlKey: true });
    expect(AREA.map(held)).not.toEqual(before);
    await paste('6:3');
    expect(AREA.map(held)).toEqual(before);
    expect(barText()).toBe('');
    expectArea(AREA);
  });

  it('changes nothing pasted a second time', async () => {
    render(<Harness plan={NINE} songs={SONGS} />);
    grow('6:3', 'Up', 'Left');
    key('6:3', 'c', { ctrlKey: true });
    const before = words();
    await paste('6:3');
    await paste('5:2');
    expectArea(AREA);
    expectNoChange(before);
  });

  it.each(['5:2', '6:3'])("pastes from its first cell through the menu opened on %s", async (on) => {
    render(<Harness plan={NINE} songs={SONGS} />);
    grow('6:3', 'Up', 'Left');
    key('6:3', 'c', { ctrlKey: true });
    const before = words();
    fireEvent.contextMenu(cell(on));
    fireEvent.click(screen.getByRole('button', { name: 'Paste' }));
    await settle();
    expectArea(AREA);
    expectNoChange(before);
  });

  it('puts plain words into its first cell, and selects it', async () => {
    render(<Harness plan={NINE} songs={SONGS} />);
    const anchor = held('6:4');
    grow('6:4', 'Up', 'Left');
    pasteEvent({ 'text/plain': 'From elsewhere' });
    await settle();
    expect(held('5:3')).toBe('From elsewhere');
    expect(held('6:4')).toBe(anchor);
    expect(cell('5:3')).toHaveAttribute('data-selected');
    expect(marked()).toEqual([]);
  });

  it('says on its first cell why plain words do not go in', async () => {
    render(<Harness plan={NINE} songs={SONGS} />);
    grow('6:3', 'Up', 'Left');
    pasteEvent({ 'text/plain': 'From elsewhere' });
    await settle();
    expect(within(cell('5:2')).getByRole('alert')).toHaveTextContent('Copy a People cell to paste people here.');
    expect(barText()).toBe('');
  });

  it('leaves someone who has moved on while the clipboard is read where they are', async () => {
    render(<Harness plan={NINE} songs={SONGS} />);
    let answer: (items: unknown[]) => void = () => undefined;
    grow('6:3', 'Up', 'Left');
    key('6:3', 'c', { ctrlKey: true });
    const before = words();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: () => new Promise<unknown[]>((done) => (answer = done)) } });
    await paste('6:3');
    key('6:3', 'ArrowDown');
    await act(async () => answer([]));
    expectNoChange(before);
    expect(cell('7:3')).toHaveAttribute('data-selected');
  });

  describe('with a paste key that waits', () => {
    it.each([
      ['pastes from its first cell', () => undefined],
      ['still does when Escape ends the block meanwhile', () => key('6:3', 'Escape')],
    ])('%s', async (_, meanwhile) => {
      render(<Harness plan={NINE} songs={SONGS} />);
      grow('6:3', 'Up', 'Left');
      key('6:3', 'c', { ctrlKey: true });
      const before = words();
      realKey(5);
      key('6:3', 'v', { ctrlKey: true });
      meanwhile();
      await settle(30);
      expectArea(AREA);
      expectNoChange(before);
    });
  });
});

describe("a heading's cell that takes no paste", () => {
  it('says why on the cell for one cell of words, and counts it for a block', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => '5' } });
    render(<Harness plan={sectionPlan('sections', { canEdit: true, startMinutes: 8 * 60 })} />);
    const row = () => Number(grid().querySelector('tr.v3-bk-sec')!.getAttribute('data-row'));
    const at = row() + ':1';
    const before = cell(at).textContent;
    await pasteAt(at);
    expect(within(cell(at)).getByRole('alert')).toHaveTextContent('A section takes no minutes. Set its time in Section timing.');
    expect(cell(at).textContent).toContain(before!);
    expect(barText()).toBe('');
    // Two durations of activities, pasted from the heading's set time down.
    delete (navigator as { clipboard?: unknown }).clipboard;
    const under = row() + 1;
    select(under + ':1');
    key(under + ':1', 'ArrowDown', { shiftKey: true });
    key(under + ':1', 'c', { ctrlKey: true });
    await pasteAt(at);
    expect(said()).toBe('1 cell takes no paste. Left as it was.');
    expect(within(cell(at)).queryByRole('alert')).toBeNull();
  });

  it('says why on the first cell of a block made upwards, which is where the paste starts', async () => {
    render(<Harness plan={sectionPlan('sections', { canEdit: true, startMinutes: 8 * 60 })} />);
    const row = Number(grid().querySelector('tr.v3-bk-sec')!.getAttribute('data-row'));
    const [at, under] = [row + ':1', row + 1 + ':1'];
    select(under);
    key(under, 'c', { ctrlKey: true });
    key(under, 'ArrowUp', { shiftKey: true });
    const before = cell(under).textContent;
    key(under, 'v', { ctrlKey: true });
    await settle();
    expect(within(cell(at)).getByRole('alert')).toHaveTextContent('A section takes no minutes. Set its time in Section timing.');
    expect(cell(under).textContent).toBe(before);
    expect(barText()).toBe('');
  });
});

describe("a cell's link", () => {
  const link = '<a href="https://example.org/x" data-cell-url="https://example.org/x" class="runsheet-cell-link">https://example.org/x</a>';
  const linked = changed(BASE, (activity) =>
    activity.id === ACT.mc1 ? { detail: '<p>Run sheet</p>' + link, fields: { ...activity.fields, DESCRIPTION: '<p>Run sheet</p>' + link } } : {},
  );

  it('comes with its cell, and is no part of the name the cell gives an Activity', async () => {
    render(<Harness plan={linked} />);
    select('6:3');
    key('6:3', 'c', { ctrlKey: true });
    await pasteAt('3:0');
    expect(within(cell('3:0')).getByRole('textbox')).toHaveValue('Run sheet');
    select('6:3');
    key('6:3', 'ArrowRight', { shiftKey: true });
    key('6:3', 'c', { ctrlKey: true });
    await pasteAt('2:3');
    expect(within(cell('2:3')).getByRole('link')).toHaveAttribute('href', 'https://example.org/x');
  });
});

describe('a refusal of words', () => {
  it('leaves the cell once a later paste there goes in', async () => {
    let held = 'soon';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => held } });
    render(<Harness />);
    await pasteAt('3:1');
    expect(within(cell('3:1')).getByRole('alert')).toHaveTextContent('Use 2, 2:30 or 1:02:30.');
    held = '7';
    key('3:1', 'v', { ctrlKey: true });
    await settle();
    expect(within(cell('3:1')).queryByRole('alert')).toBeNull();
  });
});
