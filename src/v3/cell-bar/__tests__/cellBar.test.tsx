/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { Harness, MANILA, clearMedia, mockMedia } from '@/v3/bulk/__fixtures__/harness';
import { CellBar, draftCellLabel, keyboardInset } from '..';
import { usePress } from '../press';

jest.mock('@/v3/editor/styles', () => ({}));

const bar = () => screen.queryByRole('toolbar', { name: 'Cell navigation' });
const grid = () => screen.getByRole('table', { name: 'Table grid' });
const frame = () => document.querySelector('.v3-bk') as HTMLElement;
/** jsdom has no PointerEvent: a pointer event of the given type, as a browser sends it. */
const pointer = (target: Element, type: 'pointerdown' | 'pointerup', pointerType: string, clientX = 0) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return fireEvent(target, event);
};

afterEach(() => {
  clearMedia();
  delete (window as { visualViewport?: unknown }).visualViewport;
});

describe('draftCellLabel', () => {
  it('never reads a value that is only in the draft as saved', () => {
    expect(draftCellLabel('changed')).toEqual({ state: 'Changed', tone: 'pending' });
    for (const mark of ['notSaved', 'review'] as const) expect(draftCellLabel(mark)).toEqual({ state: 'Not saved', tone: 'bad' });
    expect(draftCellLabel(undefined)).toEqual({ state: '', tone: null });
  });
});

describe('keyboardInset', () => {
  it('reads how far the on-screen keyboard covers the page from the visual viewport', () => {
    expect(keyboardInset({ innerHeight: 844, visualViewport: { height: 500, offsetTop: 0 } })).toBe(344);
    expect(keyboardInset({ innerHeight: 844, visualViewport: { height: 500, offsetTop: 40 } })).toBe(304);
    expect(keyboardInset({ innerHeight: 844, visualViewport: { height: 900, offsetTop: 0 } })).toBe(0);
    expect(keyboardInset({ innerHeight: 844, visualViewport: null })).toBe(0);
  });
});

describe('CellBar', () => {
  it('shows the column, its save state and the activity, and keeps focus in the cell while pressed', () => {
    const onMove = jest.fn();
    render(<CellBar column="Lighting" state="Saving" stateTone="pending" activity="Fast Songs" bottom={300} onMove={onMove} />);
    const toolbar = bar()!;
    expect(toolbar).toHaveTextContent('Lighting · SavingFast Songs');
    expect(toolbar.parentElement).toHaveStyle({ bottom: '300px' });
    for (const [name, move] of [
      ['Previous cell', 'prev'],
      ['Next cell', 'next'],
      ['Same column, next activity', 'down'],
      ['Hide keyboard', 'done'],
    ]) {
      const button = within(toolbar).getByRole('button', { name });
      expect(fireEvent.mouseDown(button)).toBe(false);
      fireEvent.click(button);
      expect(onMove).toHaveBeenLastCalledWith(move);
    }
  });

  it('moves on a touch press when the browser sends no click (iOS Safari), and once when it sends one', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(10_000);
    const onMove = jest.fn();
    render(<CellBar column="Lighting" state="" activity="Fast Songs" bottom={0} onMove={onMove} />);
    const next = within(bar()!).getByRole('button', { name: 'Next cell' });
    expect(pointer(next, 'pointerdown', 'touch')).toBe(false);
    pointer(next, 'pointerup', 'touch');
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenLastCalledWith('next');
    // Android Chrome follows the touch with a click: the same press, not a second move.
    now.mockReturnValue(10_100);
    fireEvent.click(next);
    expect(onMove).toHaveBeenCalledTimes(1);
    // A mouse press moves on its click alone; a later click (keyboard Enter on the button) moves.
    now.mockReturnValue(20_000);
    pointer(next, 'pointerup', 'mouse');
    expect(onMove).toHaveBeenCalledTimes(1);
    fireEvent.click(next);
    expect(onMove).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });
});

describe('a touch press on the bar', () => {
  it('keeps its click off what is under the bar once Done takes it away, and lets the next press through', () => {
    // As the leave guard listens: on the document, before the page.
    const reached = jest.fn();
    const under = document.body.appendChild(document.createElement('button'));
    document.addEventListener('click', reached, true);
    render(<CellBar column="Lighting" state="" activity="Fast Songs" bottom={0} onMove={() => undefined} />);
    const done = within(bar()!).getByRole('button', { name: 'Hide keyboard' });

    pointer(done, 'pointerup', 'touch');
    expect(fireEvent.click(under)).toBe(false);
    expect(reached).not.toHaveBeenCalled();
    // Only that one click.
    expect(fireEvent.click(under)).toBe(true);
    expect(reached).toHaveBeenCalledTimes(1);

    // WebKit sends no click for the press: the next press is its own.
    pointer(done, 'pointerup', 'touch');
    pointer(under, 'pointerdown', 'touch');
    expect(fireEvent.click(under)).toBe(true);
    expect(reached).toHaveBeenCalledTimes(2);

    document.removeEventListener('click', reached, true);
    under.remove();
  });
});

describe('C9 the cell bar in the grid', () => {
  it('comes up on a touch keyboard with the cell, sits on the visual viewport and goes with Done', async () => {
    mockMedia({ touch: true });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    (window as { visualViewport?: unknown }).visualViewport = { height: 500, offsetTop: 0, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    render(<Harness />);
    expect(bar()).toBeNull();
    const min = within(grid()).getByRole('textbox', { name: 'Duration, MC2' });
    act(() => min.focus());
    expect(min).toHaveAttribute('inputmode', 'text');
    expect(bar()).toHaveTextContent('Duration');
    expect(bar()).toHaveTextContent('MC2');
    expect(bar()!.parentElement).toHaveStyle({ bottom: '344px' });
    expect(frame()).toHaveAttribute('data-kb');
    expect((document.querySelector('.v3-ws-bulk') as HTMLElement).style.getPropertyValue('--v3-kb-h')).toBe('344px');
    fireEvent.click(screen.getByRole('button', { name: 'Hide keyboard' }));
    await waitFor(() => expect(bar()).toBeNull());
    expect(min).not.toHaveFocus();
    expect(frame()).not.toHaveAttribute('data-kb');
  });

  it('hides the tab bar and the View button while the keyboard is up, and nothing above the table (issue 520)', () => {
    const css = fs.readFileSync(path.join(__dirname, '../../bulk/bulk.css'), 'utf8');
    expect(css).toMatch(/\.v3-shell:has\(\.v3-bk\[data-kb\]\) \.v3-tabbar,\s*\.v3 \.v3-ws-bulk:has\(\.v3-bk\[data-kb\]\) \.v3-ws-fab \{\s*display: none;/);
    // The header scrolls with the table: hiding it under the keyboard would move the table by its height.
    expect(css).not.toMatch(/\[data-kb\][^{}]*(\.v3-ws-top|\.v3-bk-lead)/);
    expect(css).toMatch(/\.v3-cb \{[^}]*height: var\(--row-quiet\);/);
  });

  it('shows the save state of the focused cell', () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const min = within(grid()).getByRole('textbox', { name: 'Duration, MC2' });
    act(() => min.focus());
    fireEvent.change(min, { target: { value: '7' } });
    expect(bar()).toHaveTextContent('Duration · Changed');
  });

  it('stays away with a hardware keyboard (900 and up, no touch)', () => {
    mockMedia({ touch: false });
    render(<Harness />);
    act(() => within(grid()).getByRole('textbox', { name: 'Duration, MC2' }).focus());
    expect(bar()).toBeNull();
    expect(frame()).not.toHaveAttribute('data-kb');
  });

  it('lets Return add a line in a text cell on a touch keyboard, where Enter commits and selects the cell below on a hardware one', async () => {
    for (const touch of [true, false]) {
      mockMedia({ touch });
      const { unmount } = render(<Harness schedule={MANILA} editing />);
      act(() => within(grid()).getByRole('textbox', { name: 'Detail, MC1' }).focus());
      const editor = await screen.findByRole('textbox', { name: 'Detail, MC1' });
      await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
      fireEvent.keyDown(editor, { key: 'Enter' });
      if (touch) {
        expect(screen.queryByRole('textbox', { name: 'Detail, Slow Songs' })).not.toHaveAttribute('contenteditable');
        expect(screen.getByRole('textbox', { name: 'Detail, MC1' })).toHaveAttribute('contenteditable', 'true');
      } else {
        // R7 A3: Enter commits the open cell and only selects the one below, as in a spreadsheet.
        await waitFor(() => expect(screen.getByRole('textbox', { name: 'Detail, MC1' })).not.toHaveAttribute('contenteditable', 'true'));
        expect(screen.getByRole('textbox', { name: 'Detail, Slow Songs' })).not.toHaveAttribute('contenteditable', 'true');
        expect(grid().querySelector('[data-selected]')).toContainElement(screen.getByRole('textbox', { name: 'Detail, Slow Songs' }));
      }
      unmount();
    }
  });
});

describe('the cell bar with the tools for selected words (issue 671 G)', () => {
  it('shows those tools in place of the name and the arrows, and keeps Done', () => {
    const onMove = jest.fn();
    render(<CellBar column="Detail" state="" activity="Fast Songs" bottom={0} wordTools={<div role="toolbar" aria-label="Format the selected words"><button type="button">Bold</button></div>} onMove={onMove} />);
    const toolbar = bar()!;
    expect(within(toolbar).getByRole('toolbar', { name: 'Format the selected words' })).toBeInTheDocument();
    expect(within(toolbar).queryByRole('button', { name: 'Previous cell' })).toBeNull();
    expect(within(toolbar).queryByRole('button', { name: 'Next cell' })).toBeNull();
    expect(toolbar).not.toHaveTextContent('Fast Songs');
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Hide keyboard' }));
    expect(onMove).toHaveBeenLastCalledWith('done');
  });

  it('presses a tool on a tap, and nothing for a touch that moved: that is a scroll of the row', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(10_000);
    const run = jest.fn();
    render(<CellBar column="Detail" state="" activity="Fast Songs" bottom={0} wordTools={<PressedTool run={run} />} onMove={() => undefined} />);
    const italic = within(bar()!).getByRole('button', { name: 'Italic' });
    pointer(italic, 'pointerdown', 'touch', 0);
    pointer(italic, 'pointerup', 'touch', 40);
    expect(run).not.toHaveBeenCalled();
    pointer(italic, 'pointerdown', 'touch', 100);
    pointer(italic, 'pointerup', 'touch', 103);
    expect(run).toHaveBeenCalledTimes(1);
    now.mockRestore();
  });
});

/** A tool of the bar, pressed the way the phone's word tools press. */
function PressedTool({ run }: { run: () => void }) {
  const press = usePress();
  return <button type="button" aria-label="Italic" {...press(run)} />;
}
