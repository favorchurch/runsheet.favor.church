/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import type { SaveDraftInput } from '@/lib/v3/plan/draft/types';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { Harness, barText, draftSend, pressSave } from '../../__fixtures__/harness';
import { forgetCopy } from '../source';

/*
 * Issue 671 D on the real workspace and grid: a block copied in one service and pasted in another, through the keys,
 * the browser's paste event and the menu.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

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
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));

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
  forgetCopy();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});
afterEach(async () => {
  cleanup();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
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
    // Slow Songs had no key of its own: its library key, D, is not carried.
    expect(songs).toEqual([
      [ACT.fastSongs, 'SONGITEMID', '911'],
      [ACT.fastSongs, 'SONGKEYS', 'G'],
      [ACT.slowSongs, 'SONGITEMID', '912'],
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

  it('counts nothing when what is pasted is what the cells hold', async () => {
    render(<Harness plan={NINE} songs={SONGS} />);
    copyBlock();
    await pasteAt('5:0');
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
    key('3:3', 'v', { ctrlKey: true });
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
    pasteEvent({ 'text/html': mc1, 'text/plain': 'Welcome and invite for prayer.' });
    expect(cell('3:3')).toHaveTextContent('Welcome and invite for prayer.');
    delete (document as { execCommand?: unknown }).execCommand;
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
