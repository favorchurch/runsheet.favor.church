/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import fs from 'fs';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import path from 'path';
import { isAppOutdated, resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { WorkspaceActions } from '@/v3/workspace/types';
import { Harness, barText, clearMedia, draftSend, notStored, pressSave, saveBar } from '../__fixtures__/harness';
import { LONG_PRESS_MS } from '../menu/useLongPress';
import { forgetCopy } from '../paste/source';

/*
 * Issue 351, the cell menu, the clipboard and the row actions (HANDOFF 4: M1 to M7, R1), on the real workspace, grid
 * and draft (runsheet 542): no row action reaches the plan actions before Save.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const PLAN = fixturePlan({ canEdit: true });
const grid = () => screen.getByRole('table', { name: 'Table grid' });
const box = (name: string) => within(grid()).getByRole('textbox', { name });
const cellOf = (el: HTMLElement) => el.closest('td, th') as HTMLElement;
const detail = (title: string) => cellOf(box('Detail, ' + title));
const minutes = (title: string) => cellOf(box('Duration, ' + title));
const titleBox = (row: number) => box('Activity title, row ' + row) as HTMLTextAreaElement;
const activityCell = (row: number) => cellOf(titleBox(row));
const people = (row: number) => grid().querySelectorAll<HTMLElement>('tbody tr[data-row]')[row].querySelector<HTMLElement>('td.v3-bk-ppl')!;
const titles = () => [...grid().querySelectorAll<HTMLTextAreaElement>('tbody tr[data-row] th textarea')].map((el) => el.value);
const menu = () => screen.queryByRole('group', { name: / cell and row actions for / });
const inMenu = (name: string) => within(menu()!).getByRole('button', { name });
const strip = () => [...menu()!.querySelectorAll('.v3-bk-mstrip button')].map((el) => el.getAttribute('aria-label'));
const items = () => [...menu()!.querySelectorAll('.v3-bk-mi')].map((el) => el.textContent);
const undo = () => fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
const redo = () => fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
/** What the note at the block says. */
const said = () => document.querySelector('[data-block-note]')?.textContent ?? '';
const settle = (ms = 60) => act(() => new Promise((r) => setTimeout(r, ms)));
const select = (el: HTMLElement) => act(() => el.focus());

/** One pointer event as the browser sends it (jsdom has no PointerEvent, so its fields are set by hand). */
function pointer(target: Element, type: string, init: { x?: number; y?: number; kind?: string; primary?: boolean } = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.x ?? 10, clientY: init.y ?? 10, button: 0 });
  Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: init.kind ?? 'mouse' }, isPrimary: { value: init.primary ?? true } });
  act(() => {
    target.dispatchEvent(event);
  });
}

async function openMenu(cell: HTMLElement) {
  fireEvent.contextMenu(cell);
  await waitFor(() => expect(menu()).toBeInTheDocument());
  return menu()!;
}

/** The menu's format tools act once the cell's copy has its editor. */
async function formatReady() {
  await waitFor(() => expect(inMenu('Bold')).toHaveAttribute('aria-disabled', 'false'));
}

/** The plan actions, spied, over the fixture plan. */
function spied(over: Partial<WorkspaceActions> = {}) {
  const base = fixtureActions(PLAN);
  const actions = {
    addActivity: jest.fn(base.addActivity),
    moveActivity: jest.fn(base.moveActivity),
    duplicateActivity: jest.fn(base.duplicateActivity),
    deleteActivity: jest.fn(base.deleteActivity),
    restoreActivity: jest.fn(base.restoreActivity),
    refresh: jest.fn(),
  };
  return Object.assign(actions, over) as typeof actions;
}

// jsdom has no layout: ProseMirror asks a Range where the caret is when it scrolls to it.
beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
});
beforeEach(() => {
  forgetCopy();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});
afterEach(async () => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
  cleanup();
  await settle();
});

describe('M1 right-click, press and hold, or Shift+F10 opens the menu of a closed cell', () => {
  it('opens on a right-click on a closed cell, which it selects, instead of the browser menu', async () => {
    render(<Harness />);
    const shown = fireEvent.contextMenu(detail('MC1'));
    expect(shown).toBe(false);
    await waitFor(() => expect(menu()).toHaveAccessibleName('Detail cell and row actions for MC1'));
    expect(detail('MC1')).toHaveAttribute('data-selected');
    expect(detail('MC1')).not.toHaveAttribute('data-editing');
  });

  it('leaves the browser its own menu inside an open cell', async () => {
    render(<Harness />);
    select(detail('MC1'));
    fireEvent.keyDown(detail('MC1'), { key: 'F2' });
    await waitFor(() => expect(box('Detail, MC1')).toHaveAttribute('contenteditable', 'true'));
    expect(fireEvent.contextMenu(box('Detail, MC1'))).toBe(true);
    expect(menu()).toBeNull();
  });

  it('opens with Shift+F10 and with the menu key on the selected cell', async () => {
    render(<Harness />);
    select(minutes('MC1'));
    fireEvent.keyDown(minutes('MC1'), { key: 'F10', shiftKey: true });
    await waitFor(() => expect(menu()).toHaveAccessibleName('Duration cell and row actions for MC1'));
    fireEvent.keyDown(menu()!, { key: 'Escape' });
    expect(menu()).toBeNull();
    fireEvent.keyDown(minutes('MC1'), { key: 'ContextMenu' });
    expect(menu()).toBeInTheDocument();
  });

  it('opens on a finger held still on a cell, not on a held mouse, a finger that moves or a second finger', async () => {
    render(<Harness />);
    const cell = detail('MC2');
    pointer(cell, 'pointerdown', { kind: 'mouse' });
    await settle(LONG_PRESS_MS + 100);
    expect(menu()).toBeNull();
    pointer(cell, 'pointerdown', { kind: 'touch', x: 10, y: 10 });
    pointer(cell, 'pointermove', { kind: 'touch', x: 30, y: 10 });
    await settle(LONG_PRESS_MS + 100);
    expect(menu()).toBeNull();
    pointer(cell, 'pointerdown', { kind: 'touch' });
    pointer(document.body, 'pointerdown', { kind: 'touch', primary: false });
    await settle(LONG_PRESS_MS + 100);
    expect(menu()).toBeNull();
    pointer(cell, 'pointerdown', { kind: 'touch' });
    await settle(LONG_PRESS_MS + 100);
    expect(menu()).toHaveAccessibleName('Detail cell and row actions for MC2');
    // The tap the lifted finger sends does not reach the cell.
    fireEvent.click(cell);
    expect(cell).not.toHaveAttribute('data-editing');
  });

  // Issue 671 I: someone who may only read selects a cell and copies it.
  it('gives viewers a menu of Copy alone, and no row grip', () => {
    render(<Harness plan={fixturePlan({ canEdit: false })} />);
    const table = screen.getByRole('table', { name: 'Runsheet table' });
    const cell = within(table).getByText('MC1').closest('th')!;
    expect(fireEvent.contextMenu(cell)).toBe(false);
    expect(menu()).toBeNull();
    expect(within(screen.getByRole('group', { name: 'Selected cells' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Copy']);
    expect(table.querySelector('.v3-bk-grip')).toBeNull();
  });
});

describe('M2 a 228px floating menu: a row of icons, then the row actions', () => {
  it('has Cut, Copy, Paste, then the format tools on a text cell, then the row actions', async () => {
    render(<Harness />);
    await openMenu(detail('MC1'));
    expect(strip()).toEqual(['Cut', 'Copy', 'Paste', 'Bold', 'Italic', 'Underline', 'Strikethrough', 'Text colour', 'Highlight', 'Bulleted list', 'Numbered list', 'Align left', 'Align centre', 'Align right', 'Clear formatting']);
    expect(within(menu()!).getByRole('toolbar', { name: 'Detail cell' })).toBeInTheDocument();
    expect(items()).toEqual(['Insert above', 'Insert below', 'Move up', 'Move down', 'Add song', 'Clear contents', 'Delete row']);
    // A floating panel, not a dialog or a sheet.
    expect(menu()).toHaveClass('v3-bk-menu');
    expect(menu()).not.toHaveAttribute('aria-modal');
  });

  it('has no format tools on Activity, Duration and People cells', async () => {
    render(<Harness />);
    for (const cell of [activityCell(7), minutes('MC1'), people(6)]) {
      await openMenu(cell);
      expect(strip()).toEqual(['Cut', 'Copy', 'Paste']);
      expect(within(menu()!).queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
      fireEvent.keyDown(menu()!, { key: 'Escape' });
    }
  });

  it('says Change song on an activity with a song', async () => {
    render(<Harness songs={{ [PLAN.activities[5].id]: [{ id: 3, title: 'Morning Mercies', key: 'G' }] }} />);
    await openMenu(activityCell(6));
    expect(items()).toContain('Change song');
    fireEvent.keyDown(menu()!, { key: 'Escape' });
    await openMenu(activityCell(7));
    expect(items()).toContain('Add song');
  });

  it('is 228px wide at every size with 30px rows, 36px on touch, and no sheet rule', () => {
    const css = fs.readFileSync(path.join(__dirname, '../bulk.css'), 'utf8');
    const tokens = fs.readFileSync(path.join(__dirname, '../../styles/tokens.css'), 'utf8');
    const px = (name: string) => Number(new RegExp('--' + name + ':\\s*(\\d+)px').exec(tokens)![1]);
    const rule = /\.v3 \.v3-bk-menu \{([^}]*)\}/.exec(css)![1];
    expect(rule).toMatch(/position: fixed;/);
    expect(rule).toMatch(/width: calc\(var\(--s7\) \* 4 \+ var\(--s6\) \+ var\(--s1\)\);/);
    expect(px('s7') * 4 + px('s6') + px('s1')).toBe(228);
    expect(rule).toMatch(/--v3-bk-mi-h: calc\(var\(--s5\) \+ var\(--r1\)\);/);
    expect(px('s5') + px('r1')).toBe(30);
    expect(css).toMatch(/@media \(pointer: coarse\) \{\s*\.v3 \.v3-bk-menu \{\s*--v3-bk-mi-h: calc\(var\(--s6\) \+ var\(--s1\)\);/);
    expect(px('s6') + px('s1')).toBe(36);
    expect(css).toMatch(/\.v3 \.v3-bk-mi \{[^}]*font: 400 var\(--t-s\)/);
    expect(css).not.toMatch(/@media \(max-width: 599px\) \{[^}]*\.v3-bk-menu/);
    expect(css).toMatch(/\.v3 \.v3-bk-mstrip \{[^}]*overflow-x: auto;/);
  });
});

describe('M3 the menu never covers its cell', () => {
  it('opens above a cell near the bottom of the window, at the cell\'s left edge', async () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    const size = (value: number) =>
      function (this: HTMLElement) {
        return this.classList.contains('v3-bk-menu') ? value : 0;
      };
    jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(size(228));
    jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(size(300));
    jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(size(300));
    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(size(300));
    render(<Harness />);
    const cell = detail('Sermon');
    const real = Element.prototype.getBoundingClientRect;
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this === cell ? ({ top: 800, bottom: 870, left: 700, right: 960, width: 260, height: 70 } as DOMRect) : real.call(this);
    });
    await openMenu(cell);
    await waitFor(() => expect(menu()).toHaveStyle({ top: 800 - 6 - 300 + 'px', left: '700px' }));
  });

  // The page's scroll is faked per test and put back after it.
  const pageScroll = ['scrollY', 'scrollBy'].map((key) => [key, Object.getOwnPropertyDescriptor(window, key)] as const);
  afterEach(() => {
    for (const [key, was] of pageScroll) {
      if (was) Object.defineProperty(window, key, was);
      else delete (window as unknown as Record<string, unknown>)[key];
    }
    for (const key of ['scrollHeight', 'clientHeight']) delete (document.documentElement as unknown as Record<string, unknown>)[key];
  });

  /** A 390 by 300 window with a 400px menu: nothing that tall fits beside a 290px cell. */
  const shortWindow = () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 300 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const size = (value: number) =>
      function (this: HTMLElement) {
        return this.classList.contains('v3-bk-menu') ? value : 0;
      };
    jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(size(228));
    jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(size(400));
    jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(size(400));
    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(size(400));
  };
  /** A box (or the page) that scrolls over `height` px of content, from `at`, recording each scroll. */
  const scrolling = (el: HTMLElement, height: number, at = 0) => {
    const state = { at, calls: [] as number[] };
    const page = el === document.documentElement;
    const visible = page ? window.innerHeight : 300;
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => height });
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => visible });
    if (page) {
      Object.defineProperty(window, 'scrollY', { configurable: true, get: () => state.at });
      Object.defineProperty(window, 'scrollBy', {
        configurable: true,
        writable: true,
        value: (_x: number, y: number) => {
          state.calls.push(y);
          state.at += y;
        },
      });
    } else {
      el.style.overflowY = 'auto';
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => state.at,
        set: (value: number) => {
          state.calls.push(value - state.at);
          state.at = value;
        },
      });
    }
    return state;
  };
  /** The Sermon detail cell, `top` to `bottom` in the window before `scrolled()` moves it up. */
  const tallCell = (scrolled: () => number, bottom = 295, top = 5) => {
    const cell = detail('Sermon');
    const real = Element.prototype.getBoundingClientRect;
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this === cell ? ({ top: top - scrolled(), bottom: bottom - scrolled(), left: 10, right: 380, width: 370, height: bottom - top } as DOMRect) : real.call(this);
    });
    return cell;
  };
  /** The menu as drawn never meets the cell. */
  const clear = (cell: HTMLElement) => {
    const at = cell.getBoundingClientRect();
    const style = menu()!.style;
    const height = Math.min(400, parseFloat(style.maxHeight));
    // A menu drawn up from its bottom edge, or down from its top.
    const bottom = style.bottom ? window.innerHeight - parseFloat(style.bottom) : parseFloat(style.top) + height;
    const top = style.bottom ? bottom - height : parseFloat(style.top);
    expect(bottom <= at.top || top >= at.bottom).toBe(true);
  };

  it('scrolls a cell nearly as tall as the window to make room below it instead of covering it', async () => {
    shortWindow();
    render(<Harness />);
    const page = scrolling(window.document.documentElement, 2000);
    const cell = tallCell(() => page.at);
    await openMenu(cell);
    // Below needs 80px and had 300 - 8 - 295 - 6 = -9: the cell goes up 89px, the menu opens under it.
    await waitFor(() => expect(menu()).toHaveStyle({ top: 295 - 89 + 6 + 'px', maxHeight: '80px' }));
    expect(page.at).toBe(89);
    // A scroll of the person's own after that is left alone.
    page.calls.length = 0;
    page.at = 40;
    fireEvent.scroll(document);
    await settle();
    expect(page.calls).toEqual([]);
    // Placed again for where the cell is now: in the 31px left below it, not over it.
    expect(menu()).toHaveStyle({ top: 295 - 40 + 6 + 'px', maxHeight: '31px' });
    clear(cell);
  });

  it('scrolls the grid that holds the cell, not the page, when the grid can scroll that far', async () => {
    shortWindow();
    render(<Harness />);
    const page = scrolling(window.document.documentElement, 2000);
    const wrap = scrolling(grid().closest<HTMLElement>('.v3-bk-wrap')!, 1000);
    const cell = tallCell(() => wrap.at + page.at);
    await openMenu(cell);
    await waitFor(() => expect(menu()).toHaveStyle({ top: 295 - 89 + 6 + 'px' }));
    expect(wrap.at).toBe(89);
    expect(page.calls).toEqual([]);
  });

  it('scrolls the cell down to open above it when it cannot go up', async () => {
    shortWindow();
    render(<Harness />);
    const wrap = scrolling(grid().closest<HTMLElement>('.v3-bk-wrap')!, 1000, 1000 - 300);
    const cell = tallCell(() => wrap.at - 700);
    await openMenu(cell);
    // Above needs 80px and had 5 - 6 - 8 = -9: the cell goes down 89px and the menu ends 6px above it.
    await waitFor(() => expect(menu()).toHaveStyle({ bottom: 300 - (5 + 89 - 6) + 'px', maxHeight: '80px' }));
    clear(cell);
    expect(wrap.at).toBe(700 - 89);
  });

  it('scrolls inside the little room beside the cell, never over it, when nothing can scroll', async () => {
    shortWindow();
    render(<Harness />);
    const page = scrolling(window.document.documentElement, 300);
    const cell = tallCell(() => page.at, 230);
    await openMenu(cell);
    // 300 - 8 - 230 - 6 = 56px below: under MENU_MIN_HEIGHT, at least a row.
    await waitFor(() => expect(menu()).toHaveStyle({ top: 230 + 6 + 'px', maxHeight: '56px' }));
    expect(page.calls).toEqual([]);
    clear(cell);
  });

  it('scrolls the cell for one row, its top past the window, when the free side is under a row and nothing scrolls far enough for more', async () => {
    shortWindow();
    render(<Harness />);
    // The page goes up 40px at most: short of the 64px for MENU_MIN_HEIGHT below, enough for one row.
    const page = scrolling(window.document.documentElement, 340);
    const cell = tallCell(() => page.at, 270);
    await openMenu(cell);
    // 16px below, 44 - 16 = 28px of scroll: the cell's top goes to -23 and the menu gets its one row under it.
    await waitFor(() => expect(menu()).toHaveStyle({ top: 270 - 28 + 6 + 'px', maxHeight: '44px' }));
    expect(page.calls).toEqual([28]);
    expect(cell.getBoundingClientRect().top).toBeLessThan(0);
    clear(cell);
    // Placed again on a resize, it does not scroll again.
    fireEvent(window, new Event('resize'));
    await settle();
    expect(page.calls).toEqual([28]);
    clear(cell);
  });

  it('scrolls the cell as far as it can when nothing goes the whole row, still beside it', async () => {
    shortWindow();
    render(<Harness />);
    // 20px of page scroll for a 28px row deficit.
    const page = scrolling(window.document.documentElement, 320);
    const cell = tallCell(() => page.at, 270);
    await openMenu(cell);
    // 300 - 8 - 250 - 6 = 36px below once the cell is 20px up.
    await waitFor(() => expect(menu()).toHaveStyle({ top: 250 + 6 + 'px', maxHeight: '36px' }));
    expect(page.calls).toEqual([20]);
    clear(cell);
  });

  it('scrolls the cell down for one row above it when that is the shorter scroll, drawing the menu up from above the cell', async () => {
    shortWindow();
    render(<Harness />);
    // The grid is at its end (it cannot go up) and goes down 30px at most.
    const wrap = scrolling(grid().closest<HTMLElement>('.v3-bk-wrap')!, 330, 30);
    const cell = tallCell(() => wrap.at - 30, 298, 40);
    await openMenu(cell);
    // Above had 40 - 6 - 8 = 26px: 44 - 26 = 18px down, and the menu's bottom edge is 6px above the cell's top at 58.
    await waitFor(() => expect(menu()).toHaveStyle({ bottom: 300 - 52 + 'px', maxHeight: '44px' }));
    expect(wrap.calls).toEqual([-18]);
    clear(cell);
  });
});

describe('M4 format from the menu applies to the whole closed cell', () => {
  it('bolds the whole cell without opening it, keeps the menu open, and one undo takes it all back', async () => {
    render(<Harness />);
    await openMenu(detail('MC1'));
    await formatReady();
    fireEvent.click(inMenu('Bold'));
    await waitFor(() => expect(detail('MC1').querySelector('strong')).toHaveTextContent('Welcome and invite for prayer.'));
    fireEvent.click(inMenu('Italic'));
    await waitFor(() => expect(detail('MC1').querySelector('em')).toHaveTextContent('Welcome and invite for prayer.'));
    expect(menu()).toBeInTheDocument();
    expect(detail('MC1')).not.toHaveAttribute('data-editing');
    expect(grid().querySelector('[contenteditable="true"]')).toBeNull();
    fireEvent.keyDown(menu()!, { key: 'Escape' });
    undo();
    await waitFor(() => expect(detail('MC1').querySelector('strong, em')).toBeNull());
    expect(detail('MC1')).toHaveTextContent('Welcome and invite for prayer.');
    redo();
    await waitFor(() => expect(detail('MC1').querySelector('strong em, em strong')).toBeInTheDocument());
  });
});

describe('M5 cut, copy and paste act on the selected cell', () => {
  it('marks a copied cell until it is pasted; paste replaces the target and can be undone', async () => {
    render(<Harness />);
    await openMenu(detail('MC1'));
    fireEvent.click(inMenu('Copy'));
    expect(menu()).toBeNull();
    expect(detail('MC1')).toHaveAttribute('data-copied');
    expect(detail('MC1')).toHaveFocus();
    await openMenu(detail('MC2'));
    fireEvent.click(inMenu('Paste'));
    // The words, then the mark of a change that is not saved.
    await waitFor(() => expect(detail('MC2')).toHaveTextContent(/^Welcome and invite for prayer\.Changed$/));
    expect(grid().querySelector('[data-copied]')).toBeNull();
    undo();
    await waitFor(() => expect(detail('MC2')).toHaveTextContent('Tithes and offerings'));
  });

  it('copies and pastes with Ctrl or Cmd and C, V, keeping the formatting', async () => {
    render(<Harness />);
    select(detail('MC2'));
    fireEvent.keyDown(detail('MC2'), { key: 'c', metaKey: true });
    select(detail('Doors Open'));
    fireEvent.keyDown(detail('Doors Open'), { key: 'v', ctrlKey: true });
    await waitFor(() => expect(detail('Doors Open').querySelector('ul')).toHaveTextContent('Tithes and offerings'));
    expect(detail('Doors Open').querySelector('strong')).toHaveTextContent('Next steps:');
  });

  it('cuts a text cell: it empties, and its text pastes elsewhere', async () => {
    render(<Harness />);
    select(detail('MC1'));
    fireEvent.keyDown(detail('MC1'), { key: 'x', ctrlKey: true });
    // Nothing left but the mark of a change that is not saved.
    await waitFor(() => expect(detail('MC1')).toHaveTextContent(/^Changed$/));
    expect(detail('MC1')).not.toHaveAttribute('data-copied');
    select(detail('Doors Open'));
    fireEvent.keyDown(detail('Doors Open'), { key: 'v', ctrlKey: true });
    await waitFor(() => expect(detail('Doors Open')).toHaveTextContent('Welcome and invite for prayer.'));
  });

  it('leaves a Duration given no time and says so, and takes a duration', async () => {
    render(<Harness />);
    select(activityCell(7));
    fireEvent.keyDown(activityCell(7), { key: 'c', ctrlKey: true });
    select(minutes('MC2'));
    fireEvent.keyDown(minutes('MC2'), { key: 'v', ctrlKey: true });
    await waitFor(() => expect(said()).toBe('1 duration was not a time. Left as it was.'));
    expect(box('Duration, MC2')).toHaveValue('5');
    select(minutes('Sermon'));
    fireEvent.keyDown(minutes('Sermon'), { key: 'c', ctrlKey: true });
    select(minutes('MC2'));
    fireEvent.keyDown(minutes('MC2'), { key: 'v', ctrlKey: true });
    await waitFor(() => expect(box('Duration, MC2')).toHaveValue('45'));
    expect(said()).toBe('');
  });

  it('pastes people only from a People cell', async () => {
    render(<Harness />);
    select(detail('MC1'));
    fireEvent.keyDown(detail('MC1'), { key: 'c', ctrlKey: true });
    select(people(2));
    fireEvent.keyDown(people(2), { key: 'v', ctrlKey: true });
    await waitFor(() => expect(said()).toBe('1 cell takes no paste. Left as it was.'));
    expect(people(2)).toHaveTextContent('None');
    select(people(0));
    fireEvent.keyDown(people(0), { key: 'c', ctrlKey: true });
    select(people(2));
    fireEvent.keyDown(people(2), { key: 'v', ctrlKey: true });
    await waitFor(() => expect(people(2)).toHaveTextContent('Mara Santos'));
    undo();
    await waitFor(() => expect(people(2)).toHaveTextContent('None'));
  });

  it('pastes text copied in another app since the last copy here', async () => {
    let held = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn(async (text: string) => void (held = text)), readText: jest.fn(async () => held) },
    });
    try {
      render(<Harness />);
      select(detail('MC1'));
      fireEvent.keyDown(detail('MC1'), { key: 'c', ctrlKey: true });
      held = 'From the notes app';
      select(detail('Doors Open'));
      fireEvent.keyDown(detail('Doors Open'), { key: 'v', ctrlKey: true });
      await waitFor(() => expect(detail('Doors Open')).toHaveTextContent(/^From the notes appChanged$/));
      // Unchanged since the copy here: the copy keeps its formatting.
      select(detail('MC2'));
      fireEvent.keyDown(detail('MC2'), { key: 'c', ctrlKey: true });
      select(detail('Sermon'));
      fireEvent.keyDown(detail('Sermon'), { key: 'v', ctrlKey: true });
      await waitFor(() => expect(detail('Sermon').querySelector('ul')).toHaveTextContent('Tithes and offerings'));
    } finally {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it('says so when nothing was copied', async () => {
    render(<Harness />);
    select(detail('MC1'));
    fireEvent.keyDown(detail('MC1'), { key: 'v', ctrlKey: true });
    await waitFor(() => expect(within(detail('MC1')).getByRole('alert')).toHaveTextContent('Nothing to paste.'));
  });
});

describe('M6 Delete row asks first and stays in place until Save', () => {
  const struck = (row: number) => activityCell(row).closest('tr')!.classList.contains('v3-dm-deleted');
  const answerDelete = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete row' }));

  it('strikes the row through with Restore, selects the next one, sends nothing, and Undo takes it back', async () => {
    const actions = spied();
    const send = draftSend();
    render(<Harness actions={actions} send={send} />);
    const before = titles();
    await openMenu(activityCell(7));
    fireEvent.click(inMenu('Delete row'));
    answerDelete();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(struck(7)).toBe(true);
    expect(within(activityCell(7)).getByRole('button', { name: 'Restore' })).toBeInTheDocument();
    expect(titles()).toEqual(before);
    await waitFor(() => expect(activityCell(8)).toHaveFocus());
    expect(actions.deleteActivity).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    undo();
    await waitFor(() => expect(struck(7)).toBe(false));
  });

  it('sends the delete with Save, and only then', async () => {
    const actions = spied();
    const send = draftSend();
    render(<Harness actions={actions} send={send} />);
    await openMenu(activityCell(7));
    fireEvent.click(inMenu('Delete row'));
    answerDelete();
    await pressSave();
    expect(send.mock.calls[0][0].deletes).toEqual([expect.objectContaining({ itemId: PLAN.activities[6].id })]);
    expect(actions.deleteActivity).not.toHaveBeenCalled();
  });
});

describe('M7 keys in the menu', () => {
  it('opens with focus on Cut; arrows move through it; Escape closes it back to the cell', async () => {
    render(<Harness />);
    await openMenu(detail('MC1'));
    await waitFor(() => expect(inMenu('Cut')).toHaveFocus());
    const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });
    key('ArrowDown');
    expect(inMenu('Copy')).toHaveFocus();
    key('ArrowRight');
    expect(inMenu('Paste')).toHaveFocus();
    key('ArrowRight');
    expect(inMenu('Bold')).toHaveFocus();
    key('ArrowLeft');
    key('ArrowDown');
    expect(inMenu('Insert above')).toHaveFocus();
    key('End');
    expect(inMenu('Delete row')).toHaveFocus();
    key('ArrowDown');
    expect(inMenu('Cut')).toHaveFocus();
    key('ArrowUp');
    expect(inMenu('Delete row')).toHaveFocus();
    key('Escape');
    expect(menu()).toBeNull();
    expect(detail('MC1')).toHaveFocus();
  });

  it('skips Move up on the first activity', async () => {
    render(<Harness />);
    await openMenu(activityCell(1));
    expect(inMenu('Move up')).toBeDisabled();
    await waitFor(() => expect(inMenu('Cut')).toHaveFocus());
    // Copy, Paste, Insert above, Insert below, then Move down.
    for (let i = 0; i < 5; i++) fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(inMenu('Move down')).toHaveFocus();
  });
});

describe('row actions join the draft and are undoable', () => {
  it('inserts below and above, opening the new title; Undo removes it and Redo brings it back at the same place', async () => {
    const actions = spied();
    const send = draftSend();
    render(<Harness actions={actions} send={send} />);
    await openMenu(activityCell(7));
    fireEvent.click(inMenu('Insert below'));
    await waitFor(() => expect(titles()[7]).toBe('New activity'));
    await waitFor(() => expect(activityCell(8)).toHaveAttribute('data-editing'));
    expect(titleBox(8)).toHaveFocus();
    fireEvent.keyDown(titleBox(8), { key: 'Escape' });

    undo();
    await waitFor(() => expect(titles()).not.toContain('New activity'));
    redo();
    await waitFor(() => expect(titles()[7]).toBe('New activity'));

    await openMenu(activityCell(1));
    fireEvent.click(inMenu('Insert above'));
    await waitFor(() => expect(titles()[0]).toBe('New activity'));
    expect(actions.addActivity).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('moves up and down one place in the draft, keeps the cell selected, and undoes the move', async () => {
    const actions = spied();
    render(<Harness actions={actions} />);
    await openMenu(detail('MC1'));
    fireEvent.click(inMenu('Move up'));
    await waitFor(() => expect(titles()[5]).toBe('MC1'));
    await waitFor(() => expect(detail('MC1')).toHaveFocus());
    expect(detail('MC1')).toHaveAttribute('data-selected');
    await openMenu(detail('MC1'));
    fireEvent.click(inMenu('Move down'));
    await waitFor(() => expect(titles()[6]).toBe('MC1'));
    undo();
    await waitFor(() => expect(titles()[5]).toBe('MC1'));
    expect(actions.moveActivity).not.toHaveBeenCalled();
  });

  it('adds from the grid\'s Add activity as one undoable step', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await waitFor(() => expect(titles()).toHaveLength(14));
    expect(titles()[13]).toBe('New activity');
    undo();
    await waitFor(() => expect(titles()).toHaveLength(13));
  });

  it('keeps a move that Save could not store, and says so', async () => {
    const send = notStored();
    render(<Harness send={send} />);
    await openMenu(activityCell(7));
    fireEvent.click(inMenu('Move down'));
    await waitFor(() => expect(titles()[7]).toBe('MC1'));
    await pressSave();
    expect(send).toHaveBeenCalledTimes(1);
    expect(titles()[7]).toBe('MC1');
    expect(barText()).toBe('1 not saved · 0 saved');
  });

  it('keeps an inserted row when the Save gets no answer, and offers Try again', async () => {
    const send = draftSend();
    send.mockImplementationOnce(() => Promise.reject(new Error('network')));
    render(<Harness send={send} />);
    await openMenu(activityCell(7));
    fireEvent.click(inMenu('Insert below'));
    await waitFor(() => expect(titles()[7]).toBe('New activity'));
    fireEvent.keyDown(titleBox(8), { key: 'Escape' });
    await pressSave();
    expect(titles()[7]).toBe('New activity');
    expect(barText()).toContain('No answer');
    expect(within(saveBar()).getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('keeps an inserted row when the tab is older than the app, and does not offer Try again (issue 795)', async () => {
    const send = draftSend();
    send.mockImplementationOnce(() => Promise.reject(new UnrecognizedActionError('gone')));
    render(<Harness send={send} />);
    await openMenu(activityCell(7));
    fireEvent.click(inMenu('Insert below'));
    await waitFor(() => expect(titles()[7]).toBe('New activity'));
    fireEvent.keyDown(titleBox(8), { key: 'Escape' });
    await pressSave();
    expect(titles()[7]).toBe('New activity');
    expect(barText()).toBe('Not saved, reload the page first');
    expect(within(saveBar()).queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(isAppOutdated()).toBe(true);
    resetAppUpdateForTests();
  });
});

describe('R1 drag a row by its grip', () => {
  /** Rows 60px apart from y = 100, as the screen would lay them out. */
  function layRows() {
    const real = Element.prototype.getBoundingClientRect;
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const row = this.matches('tr[data-row]') ? Number(this.getAttribute('data-row')) : -1;
      return row >= 0 ? ({ top: 100 + row * 60, bottom: 160 + row * 60, left: 0, right: 1000, width: 1000, height: 60 } as DOMRect) : real.call(this);
    });
  }
  const grip = (row: number) => activityCell(row).querySelector<HTMLElement>('.v3-bk-grip')!;
  const rowEl = (row: number) => grid().querySelectorAll('tbody tr[data-row]')[row - 1];

  it('has a grip on each editor row, none on an open title', async () => {
    render(<Harness />);
    expect(grip(1)).toHaveAccessibleName('Drag to reorder Runsheet Huddle');
    select(activityCell(3));
    fireEvent.keyDown(activityCell(3), { key: 'F2' });
    expect(activityCell(3).querySelector('.v3-bk-grip')).toBeNull();
  });

  it('lifts the row, marks the edge it will land on, moves it there on release, and Undo puts it back', async () => {
    const actions = spied();
    render(<Harness actions={actions} />);
    layRows();
    const before = titles();
    const activityHead = () => [...grid().querySelectorAll('thead th')].find((th) => th.textContent?.startsWith('Activity'))!;
    pointer(grip(2), 'pointerdown', { y: 190 });
    expect(rowEl(2)).toHaveAttribute('data-lifted');
    expect(activityCell(2)).toHaveAttribute('data-selected');
    // The design keeps the selected column's header underline while the row is lifted.
    expect(activityHead()).toHaveClass('v3-bk-colf');
    pointer(grip(2), 'pointermove', { y: 100 + 4 * 60 + 30 });
    expect(rowEl(5)).toHaveAttribute('data-drop', 'after');
    expect(grid().querySelectorAll('[data-drop]')).toHaveLength(1);
    pointer(grip(2), 'pointerup', { y: 100 + 4 * 60 + 30 });
    expect(grid().querySelector('[data-lifted], [data-drop]')).toBeNull();
    expect(activityHead()).not.toHaveClass('v3-bk-colf');
    await waitFor(() => expect(titles()[4]).toBe('All-In Huddle'));
    expect(actions.moveActivity).not.toHaveBeenCalled();
    expect(activityCell(5)).toHaveTextContent('Moved down 3');
    undo();
    await waitFor(() => expect(titles()).toEqual(before));
  });

  it('marks the top edge moving up, and puts nothing anywhere on Escape', async () => {
    const actions = spied();
    render(<Harness actions={actions} />);
    layRows();
    pointer(grip(6), 'pointerdown', { y: 100 + 5 * 60 + 10 });
    pointer(grip(6), 'pointermove', { y: 100 + 1 * 60 + 10 });
    expect(rowEl(2)).toHaveAttribute('data-drop', 'before');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(grid().querySelector('[data-lifted], [data-drop]')).toBeNull();
    pointer(grip(6), 'pointerup');
    await settle();
    expect(actions.moveActivity).not.toHaveBeenCalled();
  });

  it('shows the grip on hover with a mouse and on the selected row, and draws a 4px focus-colour line', () => {
    const css = fs.readFileSync(path.join(__dirname, '../bulk.css'), 'utf8');
    expect(css).toMatch(/\.v3 \.v3-bk-grid tr:has\(\[data-selected\]\) \.v3-bk-grip,/);
    expect(css).toMatch(/@media \(hover: hover\) \{\s*\.v3 \.v3-bk-grid tbody tr:hover \.v3-bk-grip \{\s*opacity: 1;/);
    expect(css).toMatch(/tr\[data-drop='after'\] > \* \{\s*box-shadow: inset 0 calc\(var\(--s1\) \* -1\) 0 var\(--focus\)/);
    expect(css).toMatch(/tr\[data-drop='before'\] > \* \{\s*box-shadow: inset 0 var\(--s1\) 0 var\(--focus\)/);
    expect(css).toMatch(/tr\[data-lifted\] > \* \{[^}]*opacity: 0\.55;/);
  });
});
